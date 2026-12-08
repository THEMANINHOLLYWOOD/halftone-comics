"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { LABEL_H, type Point, type Size } from "@/lib/board";

interface Props {
  id: string;
  /** Where it stands on the board. */
  at: Point;
  width: number;
  /** What a screen reader calls the card. */
  label: string;
  icon: ReactNode;
  title: string;
  /** A quiet word after the title (a sheet's version). */
  tag?: string;
  /** The quiet side of the label: a panel's shot, a sheet's model. */
  meta?: ReactNode;
  /** How many wires arrive and leave. */
  inputs: number;
  outputs: number;
  selected: boolean;
  /** Its draft differs from the comic as written. */
  changed: boolean;
  /** It is going to be redrawn. */
  live?: boolean;
  /** Its size is known, so it stands where it belongs. */
  measured: boolean;
  onSize(id: string, size: Size): void;
  onSelect(id: string): void;
  children: ReactNode;
}

/**
 * One card on the board. Above it, a label: what it is on the left, a quiet
 * note on the right; the label is also the grip the card is dragged by.
 * Wires arrive at the red handle on its left edge (the number in it says how
 * many) and leave from the one on its right.
 */
export function NodeFrame({ id, at, width, label, icon, title, tag, meta, inputs, outputs, selected, changed, live = false, measured, onSize, onSelect, children }: Props) {
  const box = useRef<HTMLElement>(null);
  // Cards grow as they are typed in: the wires and the rows below follow their real size.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => onSize(id, { w: el.offsetWidth, h: el.offsetHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, [id, onSize]);

  return (
    <section
      ref={box}
      data-node={id}
      aria-label={label}
      onFocusCapture={() => onSelect(id)}
      onClickCapture={() => onSelect(id)}
      style={{ transform: `translate(${at.x}px, ${at.y}px)`, width }}
      className={`absolute top-0 left-0 transition-opacity duration-200 ${selected ? "z-10" : ""} ${measured ? "opacity-100" : "opacity-0"}`}
    >
      <div data-drag style={{ height: LABEL_H }} className="flex cursor-grab touch-none items-center justify-between gap-3 px-1.5 active:cursor-grabbing">
        {/* What it is never gives way; the quiet note beside it is cut short when there is no room. */}
        <span className={`flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tracking-[0.14em] whitespace-nowrap uppercase ${selected ? "text-white" : "text-white/85"}`}>
          <span className={`shrink-0 ${selected || live ? "text-accent" : "text-white/60"}`}>{icon}</span>
          {title}
          {tag && <span className="text-white/60">{tag}</span>}
          {changed && (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" title="Changed, not sent yet">
              <span className="sr-only">changed, not sent yet</span>
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1 truncate text-right font-mono text-[10px] tracking-[0.04em] text-white/60">{meta}</span>
      </div>
      <div
        className={`relative rounded-2xl bg-[#1e1e1e] shadow-[0_14px_40px_-18px_rgb(0_0_0/0.9)] ${
          selected ? "ring-2 ring-accent" : live ? "ring-1 ring-accent/70" : "ring-1 ring-white/10"
        }`}
      >
        {children}
        {inputs > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-0 grid h-[18px] min-w-[18px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] leading-none font-semibold text-white ring-[3px] ring-[#141414]"
          >
            {inputs}
          </span>
        )}
        {outputs > 0 && (
          <span
            aria-hidden
            className={`pointer-events-none absolute top-1/2 right-0 h-3 w-3 translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-[#141414] ${selected || changed ? "bg-accent" : "bg-[#8a8a8a]"}`}
          />
        )}
      </div>
    </section>
  );
}
