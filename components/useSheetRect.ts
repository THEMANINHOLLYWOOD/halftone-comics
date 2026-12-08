"use client";

import { useEffect, useState } from "react";

export type SheetRect = { left: number; top: number; width: number; height: number };

const keyOf = (r: SheetRect | null) => (r ? `${r.left.toFixed(1)},${r.top.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}` : "");

/**
 * Where the page sits on screen right now. It eases flat when editing starts
 * and moves with the window, so anything laid over it has to follow.
 */
export function useSheetRect(getRect: () => SheetRect | null): SheetRect | null {
  const [rect, setRect] = useState<SheetRect | null>(null);
  useEffect(() => {
    let frame = 0;
    let last = "";
    const look = () => {
      const next = getRect();
      const key = keyOf(next);
      if (key === last) return;
      last = key;
      setRect(next);
    };
    const tick = () => {
      look();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Frames can be paused (a background tab, some embedded views); a slow timer keeps the rect right.
    const timer = setInterval(look, 120);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, [getRect]);
  return rect;
}
