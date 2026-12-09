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
import { IconClose, IconNext, IconPrev } from "./icons";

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
  const drag = useRef<{ x: number; fade: number; width: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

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
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // go only moves a counter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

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

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-stage" role="dialog" aria-modal aria-label={`Compare two versions of ${a.title}`}>
      {/* Top: what this is, and the way out. */}
      <header className="flex items-center gap-2 px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Close" className="glass grid h-11 w-11 shrink-0 place-items-center rounded-full transition-transform active:scale-95">
          <IconClose />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <h2 className="truncate font-display text-[19px] leading-tight uppercase tracking-wide">{a.title}</h2>
          <p className={`${quiet} truncate text-[9.5px] text-mute`}>
            {houseA} {formatUsd(total(a))} · {houseB} {formatUsd(total(b))}
          </p>
        </div>
        <span className="h-11 w-11 shrink-0" aria-hidden />
      </header>

      {/* How to lay them together. */}
      <div className="glass mx-auto mt-1 flex rounded-full p-1" role="radiogroup" aria-label="How to compare">
        {MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={mode === m.key}
            title={m.hint}
            onClick={() => {
              setMode(m.key);
              setZoom(null);
            }}
            className={`h-8 rounded-full px-3 text-[12.5px] transition-colors ${mode === m.key ? "glass-cta" : "text-mute hover:text-ink"}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* The page itself, both versions. */}
      <div className="relative min-h-0 flex-1 px-3 py-2" style={{ containerType: "size" }}>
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
                  className={`relative touch-pan-y overflow-hidden rounded-[3px] bg-[#1f1f23] transition-shadow ${
                    pick === side ? "ring-[3px] ring-ink shadow-[0_18px_40px_-18px_rgb(0_0_0/0.6)]" : "ring-1 ring-line opacity-80"
                  }`}
                  style={{ width: "min(calc(50cqw - 0.25rem), calc(100cqh * 2 / 3))", aspectRatio: "2 / 3" }}
                >
                  <Layer page={page} style={zoomStyle} />
                  <Label text={side === "a" ? byA : byB} className="left-1.5" />
                  {pick === side && (
                    <span className={`${quiet} absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-ink px-2 py-0.5 text-[9px] whitespace-nowrap text-paper`}>✓ In your mix</span>
                  )}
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
              className="relative cursor-ew-resize touch-none overflow-hidden rounded-[3px] bg-[#1f1f23] shadow-[0_0_0_1px_rgb(255_255_255/0.06),0_2px_4px_rgb(0_0_0/0.5),0_30px_60px_-24px_rgb(0_0_0/0.95)] select-none"
              style={{ width: "min(100cqw, calc(100cqh * 2 / 3))", aspectRatio: "2 / 3" }}
              aria-label={MODES.find((m) => m.key === mode)?.hint}
            >
              {/* The second version underneath, the first over it. */}
              <Layer page={pb} style={zoomStyle} />
              <div
                className={`absolute inset-0 ${dragging ? "" : "transition-[clip-path,opacity] duration-700 ease-out"}`}
                style={
                  mode === "slide"
                    ? { clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` }
                    : { opacity: 1 - fade }
                }
              >
                <Layer page={pa} style={zoomStyle} />
              </div>
              {mode === "slide" && (
                <div
                  className={`pointer-events-none absolute inset-y-0 w-0 ${dragging ? "" : "transition-[left] duration-700 ease-out"}`}
                  style={{ left: `${split * 100}%` }}
                  aria-hidden
                >
                  <span className="absolute inset-y-0 -left-px w-0.5 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35),0_0_12px_rgb(255_255_255/0.5)]" />
                  <span className="absolute top-1/2 -left-4 grid h-8 w-8 -translate-y-1/2 place-items-center glass rounded-full text-ink">
                    <span className="text-[11px] leading-none">◀▶</span>
                  </span>
                </div>
              )}
              <Label text={byA} className="left-1.5" style={{ opacity: mode === "slide" ? (split > 0.12 ? 1 : 0) : 0.35 + 0.65 * (1 - fade) }} />
              <Label text={byB} className="right-1.5" style={{ opacity: mode === "slide" ? (split < 0.88 ? 1 : 0) : 0.35 + 0.65 * fade }} />
            </div>
          </div>
        )}
        {zoom && (
          <button
            type="button"
            onClick={() => setZoom(null)}
            className={`${quiet} absolute top-3 left-1/2 h-8 -translate-x-1/2 glass rounded-full px-3 text-[10px] text-ink`}
          >
            Zoom out
          </button>
        )}
      </div>

      {/* Which version of this page goes in the mix. */}
      <div className="flex items-center gap-1.5 px-3">
        <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous page" className="grid h-11 w-9 shrink-0 place-items-center disabled:opacity-25">
          <IconPrev />
        </button>
        {(["a", "b"] as const).map((side) => {
          const page = side === "a" ? pa : pb;
          const cost = page ? pageCost(page) : null;
          return (
            <button
              key={side}
              type="button"
              onClick={() => choose(side)}
              disabled={page?.status !== "ready"}
              aria-pressed={pick === side}
              className={`flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-[13px] transition-colors disabled:opacity-40 ${
                pick === side ? "glass-cta font-medium" : "glass text-ink"
              }`}
            >
              {pick === side && <span aria-hidden>✓</span>}
              <span className="truncate">{side === "a" ? byA : byB}</span>
              {cost && <span className={`font-mono text-[10px] tabular-nums ${pick === side ? "text-black/55" : "text-mute"}`}>{formatUsd(cost.usd)}</span>}
            </button>
          );
        })}
        <button type="button" onClick={() => go(1)} disabled={at >= ids.length - 1} aria-label="Next page" className="grid h-11 w-9 shrink-0 place-items-center disabled:opacity-25">
          <IconNext />
        </button>
      </div>

      {/* Your mix so far: each page as picked. */}
      <ol className="mx-auto mt-2 flex max-w-full gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none]" aria-label="Your mix, page by page">
        {ids.map((pageId, i) => {
          const side = picks[pageId] ?? "a";
          const page = (side === "a" ? a : b).pages.find((p) => p.id === pageId);
          const label = pageId === "cover" ? "Cover" : pageId === "back" ? "Back" : String(pageNumber(a.pages, pageId));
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
                className="flex flex-col items-center gap-0.5"
              >
                <span className={`relative block h-[42px] w-[28px] overflow-hidden rounded-[2px] bg-[#1f1f23] transition-all ${i === at ? "-translate-y-0.5 ring-2 ring-ink" : "ring-1 ring-line"}`}>
                  {page?.urls ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a 320px thumbnail
                    <img key={page.urls.w320} src={page.urls.w320} alt="" className="build-in h-full w-full object-cover" />
                  ) : (
                    <span className={`block h-full w-full ${page?.status === "pending" ? "build-shimmer" : "bg-ink/5"}`} />
                  )}
                  <span className={`absolute right-0.5 bottom-0.5 h-1.5 w-1.5 rounded-full ${side === "a" ? "bg-ink" : "bg-accent"}`} />
                </span>
                <span className="font-mono text-[8.5px] leading-none text-mute uppercase">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Make it. */}
      <div className="flex flex-col items-center gap-1 px-4 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {error && (
          <p className="text-center text-[12.5px] text-accent" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={() => void mix()}
          disabled={!ready || fromB === 0 || fromA === 0 || mixing}
          className="glass-cta h-11 w-full max-w-sm rounded-full px-4 text-[14px] font-medium transition-transform active:scale-95 disabled:bg-none disabled:bg-ink/10 disabled:text-mute disabled:shadow-none"
        >
          {mixing ? "Making your mix…" : `Make my mix · ${fromA} ${houseA} + ${fromB} ${houseB}`}
        </button>
        <p className="text-center text-[11.5px] text-mute">
          {!ready
            ? "You can mix once both versions are finished."
            : fromB === 0 || fromA === 0
              ? `Pick a page from each to mix them. A mix costs nothing: no page is drawn again.`
              : "Your mix is a new comic. Both versions stay as they are."}
        </p>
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

function Label({ text, className, style }: { text: string; className: string; style?: React.CSSProperties }) {
  return (
    <span
      className={`pointer-events-none absolute top-1.5 rounded-full bg-black/70 px-2 py-0.5 font-mono text-[9.5px] tracking-[0.12em] text-white uppercase backdrop-blur-sm transition-opacity ${className}`}
      style={style}
    >
      {text}
    </span>
  );
}
