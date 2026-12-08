"use client";

import type { PointerEvent } from "react";
import { boundsOf, fitView, visibleRect, type Point, type Rect, type Size, type View } from "@/lib/board";

interface Props {
  /** Every card on the board. */
  rects: Record<string, Rect>;
  view: View;
  screen: Size;
  selected: string | null;
  /** Cards with changes waiting. */
  changed: Set<string>;
  /** Somewhere on the map was pressed: this point of the board should be in the middle of the screen. */
  onGo(point: Point): void;
}

const MAP: Size = { w: 184, h: 128 };

/**
 * The whole board in a small box: a block for every card and a frame for the
 * part that is on screen. Pressing or dragging in it moves the view there.
 */
export function MiniMap({ rects, view, screen, selected, changed, onGo }: Props) {
  // The map is fitted to the cards alone, so it holds still while the view is dragged about in it.
  const all = boundsOf(Object.values(rects));
  if (!all) return null;
  const fit = fitView(all, MAP, { inset: 10, min: 0, max: 1 });
  const place = (r: Rect) => ({ left: r.x * fit.k + fit.x, top: r.y * fit.k + fit.y, width: Math.max(r.w * fit.k, 2), height: Math.max(r.h * fit.k, 2) });
  const go = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onGo({ x: (event.clientX - box.left - fit.x) / fit.k, y: (event.clientY - box.top - fit.y) / fit.k });
  };
  return (
    <div
      role="img"
      aria-label="Overview of the board. Press or drag in it to move there."
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        go(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) go(event);
      }}
      style={{ width: MAP.w, height: MAP.h }}
      className="pointer-events-auto absolute right-3 bottom-36 touch-none overflow-hidden rounded-xl bg-[#1f1f1f]/95 shadow-[0_10px_30px_-12px_rgb(0_0_0/0.8)] ring-1 ring-white/10 sm:top-3 sm:bottom-auto"
    >
      {Object.entries(rects).map(([id, rect]) => (
        <span key={id} style={place(rect)} className={`absolute rounded-[1px] ${id === selected ? "bg-accent" : changed.has(id) ? "bg-accent/60" : "bg-white/30"}`} />
      ))}
      <span style={place(visibleRect(view, screen))} className="absolute rounded-[2px] bg-white/[0.06] ring-1 ring-white/70" />
    </div>
  );
}
