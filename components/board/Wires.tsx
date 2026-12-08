import type { CSSProperties } from "react";

export interface Wire {
  id: string;
  /** An SVG path, in board units. */
  d: string;
  /** idle: just a connection. live: it carries a change that will be redrawn. selected: it touches the chosen card. */
  tone: "idle" | "live" | "selected";
}

// The board is scaled as a whole, so a wire's weight is divided by the zoom
// (--k, set on the board by the canvas): it stays the same on screen.
const weight = (px: number): CSSProperties => ({ strokeWidth: `calc(${px}px / var(--k, 1))` });
const dashed: CSSProperties = { strokeDasharray: "calc(7px / var(--k, 1)) calc(6px / var(--k, 1))" };

const ORDER = { idle: 0, live: 1, selected: 2 };

/** Every wire of the board: quiet grey, dashed red when it carries a change, solid red when its card is chosen. */
export function Wires({ wires }: { wires: Wire[] }) {
  // The ones that matter are drawn last, over the rest.
  const sorted = [...wires].sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
  return (
    <svg aria-hidden width="1" height="1" fill="none" strokeLinecap="round" className="pointer-events-none absolute top-0 left-0 overflow-visible">
      {sorted.map((wire) =>
        wire.tone === "selected" ? (
          <path key={wire.id} d={wire.d} style={weight(2.25)} className="stroke-accent" />
        ) : wire.tone === "live" ? (
          <path key={wire.id} d={wire.d} style={{ ...weight(1.75), ...dashed }} className="stroke-accent" />
        ) : (
          <path key={wire.id} d={wire.d} style={weight(1.5)} className="stroke-white/25" />
        ),
      )}
    </svg>
  );
}
