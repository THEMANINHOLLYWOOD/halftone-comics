"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent, type ReactNode, type Ref } from "react";
import { boundsOf, centreOn, fitView, gridStep, MAX_ZOOM, MIN_ZOOM, openingView, revealRect, wheelFactor, zoomAt, type Inset, type Point, type Rect, type Size, type View } from "@/lib/board";
import { IconPlus } from "../icons";
import { IconFit, IconMap, IconMinus, IconTidy } from "./icons";
import { MiniMap } from "./MiniMap";

/** What the board can ask of its canvas. */
export interface CanvasHandle {
  /** Show everything. */
  fit(): void;
  /** Pan just far enough that this part of the board is on screen. */
  reveal(rect: Rect): void;
  /** Zoom about the middle of the screen. */
  zoomBy(factor: number): void;
  /** Pan by this much of the screen. */
  panBy(dx: number, dy: number): void;
}

interface Props {
  ref?: Ref<CanvasHandle>;
  /** Every card: where it stands and how big it is, in board units. */
  rects: Record<string, Rect>;
  /** What the board opens on when all of it would be too small to read: the row of the sheet you came from, then that sheet alone. */
  focus: Rect[];
  /** Everything has been measured and laid out: until then the view keeps fitting itself. */
  settled: boolean;
  selected: string | null;
  /** Cards with changes waiting (the map colours them). */
  changed: Set<string>;
  /** A card was tapped (or nothing was: null). */
  onSelect(id: string | null): void;
  /** A card was dragged by its label to this place on the board. */
  onMove(id: string, at: Point): void;
  /** The "+" of the toolbar. */
  onAdd(): void;
  onTidy(): void;
  /** The run button, when there are changes to send. */
  run?: ReactNode;
  /** The cards and wires, in board units. */
  children: ReactNode;
}

/** What a press on the board has turned into. */
type Gesture =
  | { mode: "idle" }
  | { mode: "press"; id: number; start: Point; node: string | null; handle: boolean }
  | { mode: "pan"; id: number; start: Point; from: View }
  | { mode: "node"; id: number; start: Point; node: string; from: Point; k: number }
  | { mode: "pinch"; a: number; b: number; from: View; mid: Point; spread: number };

/** Safari's own pinch on a trackpad. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

/** Things that are typed in or pressed: a mouse never drags the board by them. */
const CONTROLS = "input, textarea, select, button, a[href], label";
const FIELDS = "input, textarea, select";
const START: View = { x: 0, y: 0, k: 1 };

/** The room the bars leave: the title at the top, the tools at the bottom (two rows of them on a narrow screen). */
const insetFor = (screen: Size): Inset => ({ top: 76, right: 28, bottom: screen.w < 640 ? 148 : 96, left: 28 });

const tool = "grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30";
const rule = "mx-1 h-5 w-px shrink-0 bg-white/12";

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const apart = (a: Point, b: Point) => Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);

/**
 * The dark, dotted surface the cards lie on. It owns the view: dragging the
 * background (or one finger) pans, the wheel or two fingers pan, ctrl or cmd
 * with the wheel and a pinch zoom about the pointer, and a card's label drags
 * the card. Until it is first touched, the view fits everything by itself.
 */
export function Canvas({ ref, rects, focus, settled, selected, changed, onSelect, onMove, onAdd, onTidy, run, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  /** Null until the board is first touched: the view is then the one it opens on. */
  const [view, setView] = useState<View | null>(null);
  const [screen, setScreen] = useState<Size | null>(null);
  // On a wide screen there is room for the map from the start; on a phone it would cover the cards.
  const [mapOpen, setMapOpen] = useState(() => window.innerWidth >= 900);
  const [grabbing, setGrabbing] = useState(false);

  const bounds = boundsOf(Object.values(rects));
  const fitted = screen && bounds ? fitView(bounds, screen, { inset: insetFor(screen) }) : null;
  const shown = view ?? (screen && bounds ? openingView([bounds, ...focus], screen, insetFor(screen)) : START);

  // What the pointer and wheel handlers work from: the view as of the last event, not the last render.
  const live = useRef({ shown, fitted, screen, rects, settled });
  useEffect(() => {
    live.current = { shown, fitted, screen, rects, settled };
  });
  const go = useCallback((next: View) => {
    live.current.shown = next;
    setView(next);
  }, []);
  /** The first touch: the view stops fitting itself and stays where it is. */
  const hold = () => {
    if (!view && settled) setView(shown);
  };

  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture>({ mode: "idle" });
  /** Whether the last thing done was a key press: focus that arrives by Tab is brought on screen. */
  const byKey = useRef(false);

  useImperativeHandle(
    ref,
    () => ({
      fit() {
        const { fitted: all } = live.current;
        if (all) go(all);
      },
      reveal(rect) {
        const { shown: now, screen: size } = live.current;
        if (!size) return;
        const inset = insetFor(size);
        const room = { w: size.w - inset.left - inset.right, h: size.h - inset.top - inset.bottom };
        const moved = revealRect({ ...now, x: now.x - inset.left, y: now.y - inset.top }, rect, room, 12);
        go({ ...moved, x: moved.x + inset.left, y: moved.y + inset.top });
      },
      zoomBy(factor) {
        const { shown: now, screen: size } = live.current;
        if (size) go(zoomAt(now, { x: size.w / 2, y: size.h / 2 }, factor));
      },
      panBy(dx, dy) {
        const { shown: now } = live.current;
        go({ ...now, x: now.x + dx, y: now.y + dy });
      },
    }),
    [go],
  );

  // How big the screen is.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      setScreen((now) => (now && now.w === el.clientWidth && now.h === el.clientHeight ? now : { w: el.clientWidth, h: el.clientHeight }));
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // The wheel, and Safari's trackpad pinch. Listened to directly: they must be able to stop the page from scrolling or zooming.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const local = (event: { clientX: number; clientY: number }): Point => {
      const box = el.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const wheel = (event: WheelEvent) => {
      const zooming = event.ctrlKey || event.metaKey;
      // A long text box that is being typed in scrolls itself.
      const text = (event.target as Element | null)?.closest?.("textarea");
      if (text && !zooming && text === document.activeElement && text.scrollHeight > text.clientHeight + 1) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1;
      const now = live.current.shown;
      if (zooming) return go(zoomAt(now, local(event), wheelFactor(event.deltaY * unit)));
      // Shift turns an up-and-down wheel sideways.
      const sideways = event.shiftKey && !event.deltaX;
      go({ ...now, x: now.x - (sideways ? event.deltaY : event.deltaX) * unit, y: now.y - (sideways ? 0 : event.deltaY) * unit });
    };
    let pinch: View | null = null;
    const pinchStart = (event: Event) => {
      event.preventDefault();
      // On a touch screen the fingers are already followed one by one.
      pinch = pointers.current.size ? null : live.current.shown;
    };
    const pinchMove = (event: Event) => {
      event.preventDefault();
      if (pinch) go(zoomAt(pinch, local(event as GestureEvent), (event as GestureEvent).scale));
    };
    const pinchEnd = () => {
      pinch = null;
    };
    const key = () => {
      byKey.current = true;
    };
    const press = () => {
      byKey.current = false;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", pinchStart);
    el.addEventListener("gesturechange", pinchMove);
    el.addEventListener("gestureend", pinchEnd);
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", pinchStart);
      el.removeEventListener("gesturechange", pinchMove);
      el.removeEventListener("gestureend", pinchEnd);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", press, true);
    };
  }, [go]);

  const at = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });
  const local = (point: Point): Point => {
    const box = root.current?.getBoundingClientRect();
    return box ? { x: point.x - box.left, y: point.y - box.top } : point;
  };
  const capture = (el: Element, id: number) => {
    try {
      el.setPointerCapture(id);
    } catch {
      // The pointer is already gone: nothing to hold on to.
    }
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    const mouse = event.pointerType === "mouse";
    // The middle button pans from anywhere, cards and fields included.
    if (mouse && event.button === 1) {
      event.preventDefault();
      pointers.current.set(event.pointerId, at(event));
      capture(event.currentTarget, event.pointerId);
      gesture.current = { mode: "pan", id: event.pointerId, start: at(event), from: live.current.shown };
      setGrabbing(true);
      return;
    }
    if (mouse && event.button !== 0) return;
    // With a mouse, fields are for typing in and buttons for pressing. A finger may start a pan on one, unless it is being typed in.
    const control = target.closest(CONTROLS);
    if (control && (mouse || control === document.activeElement)) return;
    pointers.current.set(event.pointerId, at(event));
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.keys()];
      const [pa, pb] = [pointers.current.get(a)!, pointers.current.get(b)!];
      capture(event.currentTarget, a);
      capture(event.currentTarget, b);
      gesture.current = { mode: "pinch", a, b, from: live.current.shown, mid: middle(pa, pb), spread: apart(pa, pb) };
      return;
    }
    if (pointers.current.size > 2) return;
    const node = target.closest("[data-node]")?.getAttribute("data-node") ?? null;
    gesture.current = { mode: "press", id: event.pointerId, start: at(event), node, handle: !!target.closest("[data-drag]") };
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const point = at(event);
    pointers.current.set(event.pointerId, point);
    const g = gesture.current;
    if (g.mode === "pinch") {
      const pa = pointers.current.get(g.a);
      const pb = pointers.current.get(g.b);
      if (!pa || !pb) return;
      // Zoom about where the fingers started, then follow where their middle has gone.
      const mid = middle(pa, pb);
      const zoomed = zoomAt(g.from, local(g.mid), apart(pa, pb) / g.spread);
      go({ ...zoomed, x: zoomed.x + mid.x - g.mid.x, y: zoomed.y + mid.y - g.mid.y });
      return;
    }
    if (g.mode === "idle" || g.id !== event.pointerId) return;
    const dx = point.x - g.start.x;
    const dy = point.y - g.start.y;
    if (g.mode === "press") {
      // A press becomes a drag once it has gone further than a shaky tap would.
      if (Math.hypot(dx, dy) < (event.pointerType === "mouse" ? 3 : 8)) return;
      capture(event.currentTarget, event.pointerId);
      const rect = g.handle && g.node ? live.current.rects[g.node] : undefined;
      if (rect && g.node) {
        gesture.current = { mode: "node", id: g.id, start: g.start, node: g.node, from: { x: rect.x, y: rect.y }, k: live.current.shown.k };
        onSelect(g.node);
      } else {
        gesture.current = { mode: "pan", id: g.id, start: g.start, from: live.current.shown };
      }
      setGrabbing(true);
    }
    const now = gesture.current;
    if (now.mode === "pan") go({ ...now.from, x: now.from.x + dx, y: now.from.y + dy });
    if (now.mode === "node") onMove(now.node, { x: Math.round(now.from.x + dx / now.k), y: Math.round(now.from.y + dy / now.k) });
  };

  const end = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const g = gesture.current;
    if (g.mode === "pinch") {
      if (event.pointerId !== g.a && event.pointerId !== g.b) return;
      // One finger lifted: the other carries on as a pan from where the view is now.
      const rest = event.pointerId === g.a ? g.b : g.a;
      const point = pointers.current.get(rest);
      gesture.current = point ? { mode: "pan", id: rest, start: point, from: live.current.shown } : { mode: "idle" };
      return;
    }
    if (g.mode === "idle" || g.id !== event.pointerId) return;
    // A press that never moved is a tap: it chooses the card under it, or none.
    if (g.mode === "press" && !cancelled) onSelect(g.node);
    gesture.current = { mode: "idle" };
    setGrabbing(false);
  };

  /** Focus that arrives by keyboard on something off screen: pan until it shows. */
  const focused = (event: FocusEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.matches(FIELDS)) hold();
    const el = root.current;
    const size = live.current.screen;
    if (!byKey.current || !el || !size || !target.closest("[data-node]")) return;
    const box = el.getBoundingClientRect();
    const it = target.getBoundingClientRect();
    const inset = insetFor(size);
    const room = { w: size.w - inset.left - inset.right, h: size.h - inset.top - inset.bottom };
    const shift = revealRect(START, { x: it.left - box.left - inset.left, y: it.top - box.top - inset.top, w: it.width, h: it.height }, room, 12);
    const now = live.current.shown;
    if (shift !== START) go({ ...now, x: now.x + shift.x, y: now.y + shift.y });
  };

  const step = gridStep(shown.k) * shown.k;
  const percent = Math.round(shown.k * 100);
  const centre = screen ? { x: screen.w / 2, y: screen.h / 2 } : { x: 0, y: 0 };

  return (
    <div ref={root} onPointerDownCapture={hold} onFocusCapture={focused} className="absolute inset-0 overflow-clip">
      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(event) => end(event, false)}
        onPointerCancel={(event) => end(event, true)}
        style={{
          backgroundImage: "radial-gradient(circle, rgb(255 255 255 / 0.14) 1px, transparent 1.5px)",
          backgroundSize: `${step}px ${step}px`,
          backgroundPosition: `${shown.x}px ${shown.y}px`,
        }}
        className={`absolute inset-0 touch-none overflow-clip select-none ${grabbing ? "cursor-grabbing" : "cursor-grab"}`}
      >
        <div
          // The wires read --k to stay the same weight on screen at any zoom.
          style={{ transform: `translate(${shown.x}px, ${shown.y}px) scale(${shown.k})`, "--k": shown.k } as CSSProperties}
          className={`absolute top-0 left-0 origin-top-left cursor-default transition-opacity duration-200 will-change-transform ${screen ? "opacity-100" : "opacity-0"}`}
        >
          {children}
        </div>
      </div>

      {mapOpen && screen && <MiniMap rects={rects} view={shown} screen={screen} selected={selected} changed={changed} onGo={(point) => go(centreOn(live.current.shown, point, screen))} />}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-center">
        {run && <div className="pointer-events-auto sm:order-2">{run}</div>}
        <div role="toolbar" aria-label="Board tools" className="pointer-events-auto flex items-center rounded-full bg-[#1f1f1f] p-1.5 shadow-[0_12px_36px_-12px_rgb(0_0_0/0.85)] ring-1 ring-white/10">
          <button type="button" onClick={onAdd} aria-label="Add pages to the story" title="Add pages" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-white transition-opacity hover:opacity-90">
            <IconPlus size={19} />
          </button>
          <span className={rule} aria-hidden />
          <button type="button" onClick={onTidy} aria-label="Tidy: put every card back in its row" title="Tidy" className={tool}>
            <IconTidy size={18} />
          </button>
          <button type="button" onClick={() => fitted && go(fitted)} aria-label="Fit the whole board on screen" title="Fit" className={tool}>
            <IconFit size={18} />
          </button>
          <button type="button" onClick={() => setMapOpen((open) => !open)} aria-pressed={mapOpen} aria-label="Overview map" title="Overview map" className={`${tool} ${mapOpen ? "bg-white/12 text-white" : ""}`}>
            <IconMap size={18} />
          </button>
          <span className={rule} aria-hidden />
          <button type="button" onClick={() => go(zoomAt(shown, centre, 0.8))} disabled={shown.k <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out" className={tool}>
            <IconMinus size={18} />
          </button>
          <button
            type="button"
            onClick={() => go(zoomAt(shown, centre, 1 / shown.k))}
            aria-label={`Zoom is ${percent}%. Set it to 100%`}
            title="Zoom to 100%"
            className="h-10 w-[52px] shrink-0 rounded-full text-center font-mono text-[11.5px] text-white/80 tabular-nums transition-colors hover:bg-white/10 hover:text-white"
          >
            {percent}%
          </button>
          <button type="button" onClick={() => go(zoomAt(shown, centre, 1.25))} disabled={shown.k >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in" className={tool}>
            <IconPlus size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
