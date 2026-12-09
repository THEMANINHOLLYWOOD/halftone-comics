"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { madeBy } from "@/lib/artists";
import { api, pageLabel } from "@/lib/client";
import { markMade, rememberKey } from "@/lib/local";
import { pageNumber } from "@/lib/pages";
import { sharedPages } from "@/lib/pair";
import { formatUsd, pageCost } from "@/lib/prices";
import { upsertComic } from "@/lib/store";
import type { Comic, ComicPage } from "@/lib/types";
import { IconClose, IconMore, IconNext, IconPrev } from "./icons";

type Mode = "slide" | "fade" | "side";
type Side = "a" | "b";

interface Props {
  /** The two versions, in a steady order (see orderTwins). */
  a: Comic;
  b: Comic;
  /** The page to start on. */
  startPage?: string;
  onClose(): void;
  /** A mix was made: open it. */
  onMixed(comic: Comic): void;
}

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em]";
const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "slide", label: "Slide", hint: "Drag across the page to wipe from one to the other" },
  { key: "fade", label: "Layer", hint: "Drag across the page to fade one through the other" },
  { key: "side", label: "Side by side", hint: "Tap the page you like" },
];
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Two versions of one comic, one by each model, laid over each other page by
 * page: wipe from one to the other, fade one through the other, or set them
 * side by side. Double-tap zooms both on the same spot, panel by panel. Pick
 * the page you like from either, and the picks make a mix of your own.
 */
export function Compare({ a, b, startPage, onClose, onMixed }: Props) {
  const ids = sharedPages(a, b);
  const [at, setAt] = useState(() => Math.max(0, ids.indexOf(startPage ?? "")));
  const [mode, setMode] = useState<Mode>("slide");
  // Starts with the first version over the whole page, then wipes open to halfway.
  const [split, setSplit] = useState(1);
  const [fade, setFade] = useState(0.5);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [picks, setPicks] = useState<Record<string, Side>>({});
  const [mixing, setMixing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The modes and the costs, behind one button.
  const [menu, setMenu] = useState(false);
  const drag = useRef<{ x: number; fade: number; width: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const menuOpen = useRef(false);

  const id = ids[Math.min(at, ids.length - 1)];
  const pa = a.pages.find((p) => p.id === id);
  const pb = b.pages.find((p) => p.id === id);
  const byA = madeBy(pa?.artist ?? a.artist)?.label ?? "First";
  const byB = madeBy(pb?.artist ?? b.artist)?.label ?? "Second";
  const houseA = madeBy(a.artist)?.label ?? "First";
  const houseB = madeBy(b.artist)?.label ?? "Second";
  const pick = picks[id] ?? "a";
  const total = (c: Comic) => c.pages.reduce((sum, p) => sum + (pageCost(p)?.usd ?? 0), 0);
  const fromB = ids.filter((pageId) => picks[pageId] === "b").length;
  const fromA = ids.length - fromB;
  const ready = a.status === "ready" && b.status === "ready";

  useEffect(() => {
    const open = window.setTimeout(() => setSplit(0.5), 350);
    return () => window.clearTimeout(open);
  }, []);

  const go = (step: number) => {
    setZoom(null);
    setAt((now) => Math.min(ids.length - 1, Math.max(0, now + step)));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (menuOpen.current) setMenu(false);
        else onClose();
      }
      else if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // go only moves a counter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  useEffect(() => {
    menuOpen.current = menu;
  }, [menu]);

  const choose = (side: Side) => setPicks((now) => ({ ...now, [id]: side }));

  const point = (event: ReactPointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height), width: box.width };
  };

  const down = (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = point(event);
    drag.current = { x: event.clientX, fade, width: p.width, moved: false };
    setDragging(true);
    if (mode === "slide") setSplit(p.x);
  };

  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const held = drag.current;
    if (!held) return;
    const dx = event.clientX - held.x;
    if (Math.abs(dx) > 4) held.moved = true;
    if (mode === "slide") setSplit(point(event).x);
    else if (mode === "fade") setFade(clamp(held.fade + dx / held.width));
  };

  const up = (event: ReactPointerEvent<HTMLElement>, side?: Side) => {
    const held = drag.current;
    drag.current = null;
    setDragging(false);
    if (!held) return;
    const dx = event.clientX - held.x;
    // Side by side: a swipe turns the page, a tap picks the page tapped.
    if (mode === "side" && Math.abs(dx) > 50) {
      go(dx < 0 ? 1 : -1);
      return;
    }
    if (held.moved) return;
    const p = point(event);
    const now = event.timeStamp;
    const last = lastTap.current;
    if (last && now - last.t < 320 && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 30) {
      // Double-tap: both versions zoom on the same spot, so one panel can be held against the other.
      lastTap.current = null;
      setZoom((z) => (z ? null : { x: p.x, y: p.y }));
      return;
    }
    lastTap.current = { t: now, x: event.clientX, y: event.clientY };
    if (mode === "side" && side) choose(side);
  };

  const mix = async () => {
    setMixing(true);
    setError(null);
    try {
      const made = await api<{ comic: Comic; maker?: string }>(`/api/comics/${a.id}/mix`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ with: b.id, picks }),
      });
      markMade(made.comic.id);
      if (made.maker) rememberKey(made.comic.id, made.maker);
      upsertComic(made.comic);
      onMixed(made.comic);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setMixing(false);
    }
  };

  const zoomStyle = zoom ? { transform: "scale(2.4)", transformOrigin: `${zoom.x * 100}% ${zoom.y * 100}%` } : undefined;
  const canMix = ready && fromA > 0 && fromB > 0;
  const costOf = (page: ComicPage | undefined) => {
    const cost = page ? pageCost(page) : null;
    return cost ? formatUsd(cost.usd) : null;
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-stage" role="dialog" aria-modal aria-label={`Compare two versions of ${a.title}`}>
      {/* Top: the way out, the title, and everything else behind one button. */}
      <header className="flex items-start gap-2 px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Close" className="glass grid h-11 w-11 shrink-0 place-items-center rounded-full transition-transform active:scale-95">
          <IconClose />
        </button>
        {/* The whole title, wrapping if it must: never cut short. */}
        <h2 className="min-w-0 flex-1 pt-1 text-center font-display text-[16px] leading-[1.15] tracking-wide text-balance uppercase">{a.title}</h2>
        <button
          type="button"
          onClick={() => setMenu((v) => !v)}
          aria-expanded={menu}
          aria-label="How to compare, and what each cost"
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-transform active:scale-95 ${menu ? "glass-cta" : "glass"}`}
        >
          <IconMore />
        </button>
      </header>

      {menu && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} aria-hidden />
          <div className="more-sheet glass-panel absolute top-[calc(max(0.5rem,env(safe-area-inset-top))+3.25rem)] right-2 z-20 w-64 rounded-3xl p-2">
            <div className="flex flex-col" role="radiogroup" aria-label="How to compare">
              {MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={mode === m.key}
                  onClick={() => {
                    setMode(m.key);
                    setZoom(null);
                    setMenu(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left active:bg-ink/5"
                >
                  <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full ring-1 ${mode === m.key ? "bg-ink ring-ink" : "ring-line"}`}>
                    {mode === m.key && <span className="h-1.5 w-1.5 rounded-full bg-paper" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14px] text-ink">{m.label}</span>
                    <span className="block text-[11.5px] leading-snug text-mute">{m.hint}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className={`${quiet} mt-1 border-t border-line px-3 pt-2.5 pb-1.5 text-[9.5px] leading-relaxed text-mute`}>
              {houseA} {formatUsd(total(a))} · {houseB} {formatUsd(total(b))}
              <br />
              <span className="normal-case tracking-normal font-sans text-[11.5px]">A mix costs nothing: no page is drawn again.</span>
            </p>
          </div>
        </>
      )}

      {/* The page itself, both versions, with nothing laid over the art. */}
      <div className="relative min-h-0 flex-1 px-2 pt-2" style={{ containerType: "size" }}>
        {mode === "side" ? (
          <div className="flex h-full items-center justify-center gap-2">
            {(["a", "b"] as const).map((side) => {
              const page = side === "a" ? pa : pb;
              return (
                <button
                  key={side}
                  type="button"
                  onPointerDown={down}
                  onPointerMove={move}
                  onPointerUp={(e) => up(e, side)}
                  onPointerCancel={() => (drag.current = null)}
                  aria-pressed={pick === side}
                  aria-label={`Use ${side === "a" ? byA : byB}'s ${pageLabel(a, pa).toLowerCase()}`}
                  className={`relative touch-pan-y overflow-hidden rounded-[3px] bg-white transition-[box-shadow,opacity] ${
                    pick === side ? "ring-[3px] ring-ink shadow-[0_18px_40px_-18px_rgb(0_0_0/0.45)]" : "ring-1 ring-line opacity-70"
                  }`}
                  style={{ width: "min(calc(50cqw - 0.25rem), calc(100cqh * 2 / 3))", aspectRatio: "2 / 3" }}
                >
                  <Layer page={page} style={zoomStyle} />
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid h-full place-items-center">
            <div
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={(e) => up(e)}
              onPointerCancel={() => {
                drag.current = null;
                setDragging(false);
              }}
              className="relative cursor-ew-resize touch-none overflow-hidden rounded-[3px] bg-white shadow-[0_2px_4px_rgb(0_0_0/0.12),0_18px_40px_-20px_rgb(0_0_0/0.55)] select-none"
              style={{ width: "min(100cqw, calc(100cqh * 2 / 3))", aspectRatio: "2 / 3" }}
              aria-label={MODES.find((m) => m.key === mode)?.hint}
            >
              {/* The second version underneath, the first over it. */}
              <Layer page={pb} style={zoomStyle} />
              <div
                className={`absolute inset-0 ${dragging ? "" : "transition-[clip-path,opacity] duration-700 ease-out"}`}
                style={mode === "slide" ? { clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` } : { opacity: 1 - fade }}
              >
                <Layer page={pa} style={zoomStyle} />
              </div>
              {mode === "slide" && (
                // Only a hairline crosses the art; the grip is under the page.
                <span
                  aria-hidden
                  className={`pointer-events-none absolute inset-y-0 -ml-px w-0.5 bg-paper shadow-[0_0_0_1px_rgb(0_0_0/0.25)] ${dragging ? "" : "transition-[left] duration-700 ease-out"}`}
                  style={{ left: `${split * 100}%` }}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Under the page: which side is which, and where the wipe is. */}
      <div className="mx-auto flex h-7 w-full items-center px-3" style={{ maxWidth: "min(100vw, 30rem)" }}>
        {zoom ? (
          <button type="button" onClick={() => setZoom(null)} className={`${quiet} mx-auto h-7 rounded-full px-3 text-[10px] text-ink glass`}>
            Zoom out
          </button>
        ) : mode === "side" ? (
          <p className={`${quiet} mx-auto text-[9.5px] text-mute`}>Tap the page you like</p>
        ) : (
          <div className="relative mx-auto h-full w-full" aria-hidden>
            <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
            <span
              className={`absolute top-1/2 grid h-6 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full glass text-[9px] leading-none text-ink ${dragging ? "" : "transition-[left] duration-700 ease-out"}`}
              style={{ left: `${(mode === "slide" ? split : 1 - fade) * 100}%` }}
            >
              ◀▶
            </span>
          </div>
        )}
      </div>

      {/* Which version of this page goes in the mix. */}
      <div className="flex items-center gap-1.5 px-2 pt-1">
        <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous page" className="grid h-11 w-9 shrink-0 place-items-center disabled:opacity-25">
          <IconPrev />
        </button>
        {(["a", "b"] as const).map((side) => {
          const page = side === "a" ? pa : pb;
          const cost = costOf(page);
          return (
            <button
              key={side}
              type="button"
              onClick={() => choose(side)}
              disabled={page?.status !== "ready"}
              aria-pressed={pick === side}
              className={`flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-[13px] transition-colors disabled:opacity-40 ${
                pick === side ? "glass-cta font-medium" : "glass text-ink"
              }`}
            >
              <span className="truncate">{side === "a" ? byA : byB}</span>
              {cost && <span className={`font-mono text-[10px] tabular-nums ${pick === side ? "text-paper/60" : "text-mute"}`}>{cost}</span>}
            </button>
          );
        })}
        <button type="button" onClick={() => go(1)} disabled={at >= ids.length - 1} aria-label="Next page" className="grid h-11 w-9 shrink-0 place-items-center disabled:opacity-25">
          <IconNext />
        </button>
      </div>

      {/* Your mix so far, as dots: black for the first version, red for the second. */}
      <div className="flex flex-col items-center gap-2 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <ol className="flex h-4 items-center gap-1.5" aria-label="Your mix, page by page">
          {ids.map((pageId, i) => {
            const side = picks[pageId] ?? "a";
            const label = pageId === "cover" ? "Cover" : pageId === "back" ? "Back" : `Page ${pageNumber(a.pages, pageId)}`;
            return (
              <li key={pageId}>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(null);
                    setAt(i);
                  }}
                  aria-current={i === at}
                  aria-label={`${label}: ${side === "a" ? houseA : houseB}`}
                  className="grid h-4 place-items-center"
                >
                  <span className={`block h-1.5 rounded-full transition-all ${i === at ? "w-4" : "w-1.5"} ${side === "a" ? "bg-ink" : "bg-accent"}`} />
                </button>
              </li>
            );
          })}
        </ol>
        {error && (
          <p className="text-center text-[12.5px] text-accent" role="alert">
            {error}
          </p>
        )}
        {/* Only once there is a mix to make: a page from each. */}
        {canMix && (
          <button
            type="button"
            onClick={() => void mix()}
            disabled={mixing}
            className="glass-cta h-10 rounded-full px-5 text-[13.5px] font-medium transition-transform active:scale-95 disabled:opacity-60"
          >
            {mixing ? "Making your mix…" : `Make my mix · ${fromA} + ${fromB}`}
          </button>
        )}
      </div>
    </div>
  );
}

/** One version of the page, filling the box (or waiting to be drawn). */
function Layer({ page, style }: { page: ComicPage | undefined; style?: React.CSSProperties }) {
  if (!page?.urls || page.status !== "ready") {
    return (
      <div className={`absolute inset-0 grid place-items-center ${page?.status === "pending" ? "build-shimmer" : "bg-ink/5"}`}>
        {page?.status === "failed" && <p className="px-4 text-center text-[12.5px] text-accent">This version of the page could not be drawn.</p>}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- stored at fixed widths already; srcset picks one
    <img
      src={page.urls.w640}
      srcSet={`${page.urls.w640} 640w, ${page.urls.w1280} 1280w`}
      sizes="(max-width: 700px) 100vw, 640px"
      alt=""
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 ease-out"
      style={style}
    />
  );
}
