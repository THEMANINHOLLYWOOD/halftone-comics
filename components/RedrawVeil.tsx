"use client";

import type { CSSProperties } from "react";
import { useSheetRect, type SheetRect } from "./useSheetRect";

/**
 * A page being redrawn stays where it is, under a soft veil with a line of
 * light passing down it, until the new drawing takes its place. Nothing new is
 * laid over the comic and nothing else moves.
 */
export function RedrawVeil({ getRect, label }: { getRect(): SheetRect | null; label: string }) {
  const rect = useSheetRect(getRect);
  if (!rect) return null;
  return <Veil label={label} style={{ position: "fixed", left: rect.left, top: rect.top, width: rect.width, height: rect.height, zIndex: 14 }} />;
}

/** The veil itself, for a page laid out in the page flow (the phone feed). */
export function Veil({ label, style, className = "" }: { label: string; style?: CSSProperties; className?: string }) {
  return (
    <div style={style} className={`redraw-veil pointer-events-none overflow-hidden rounded-[3px] ${className}`} role="status" aria-live="polite">
      <span className="absolute inset-x-0 bottom-3 flex justify-center">
        <span className="glass flex items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] text-ink">
          <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-ink" aria-hidden />
          {label}
        </span>
      </span>
    </div>
  );
}
