"use client";

// A brush over the picture: paint where something should change. The strokes
// are kept at the picture's own size and exported as a transparent PNG.

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export interface MarkHandle {
  /** The strokes as a PNG data URL, or null when nothing is painted. */
  png(): string | null;
  clear(): void;
}

export const MarkCanvas = forwardRef<MarkHandle, { width: number; height: number; brush: number; onChange?: (painted: boolean) => void }>(function MarkCanvas(
  { width, height, brush, onChange },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painted = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    painted.current = false;
    onChange?.(false);
    // A new picture means new strokes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  useImperativeHandle(ref, () => ({
    png: () => (painted.current && canvas.current ? canvas.current.toDataURL("image/png") : null),
    clear: () => {
      const c = canvas.current;
      if (!c) return;
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      painted.current = false;
      onChange?.(false);
    },
  }));

  const at = (e: React.PointerEvent) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height, scale: c.width / r.width };
  };

  const draw = (from: { x: number; y: number }, to: { x: number; y: number }, scale: number) => {
    const ctx = canvas.current!.getContext("2d")!;
    ctx.strokeStyle = "#d6321a";
    ctx.fillStyle = "#d6321a";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = brush * scale;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    if (!painted.current) {
      painted.current = true;
      onChange?.(true);
    }
  };

  return (
    <canvas
      ref={canvas}
      width={width}
      height={height}
      aria-label="Paint over the part to change"
      className="absolute inset-0 h-full w-full touch-none opacity-60"
      style={{ mixBlendMode: "normal", cursor: "crosshair" }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = at(e);
        last.current = p;
        draw(p, p, p.scale);
      }}
      onPointerMove={(e) => {
        if (!last.current) return;
        const p = at(e);
        draw(last.current, p, p.scale);
        last.current = p;
      }}
      onPointerUp={() => (last.current = null)}
      onPointerCancel={() => (last.current = null)}
    />
  );
});
