// A hero's cursor: an arrow pointer in that hero's armour, with their power
// coming off it. Dormant it is a plain white arrow, like anyone's; suiting up
// builds the suit on it piece by piece. It reacts to what it is over (a
// control, the comic, something switched off), recoils on a press, flinches
// when another hero zaps it, and has its win and knock-out moments in a scrap.
//
// Its wrapper may set --bank (a lean), --boost (0..1, how hard the propulsion
// works), --tx/--ty (the way back along its path) and --rival (0..1, how
// squared-up it is with another hero); the stylesheet does the rest.

import { useId, type CSSProperties } from "react";
import { glowOf, heroBy, type HeroId } from "@/lib/live/heroes";
import { ARROW, CURSOR_ART, GRID, HAND, HEART, PLATE_MS, PLATES, TIP } from "./cursorArt";

export type CursorState = "dormant" | "rest" | "hover" | "aim" | "blocked" | "move" | "act" | "grip" | "hit" | "suit" | "win" | "ko";

/** Where the clicking tip sits inside a cursor drawn at `size` pixels. */
export function tipOffset(size: number) {
  return { x: (TIP.x / GRID) * size, y: (TIP.y / GRID) * size };
}

const WELD = "M0 -2.4 L0.6 -0.6 L2.4 0 L0.6 0.6 L0 2.4 L-0.6 0.6 L-2.4 0 L-0.6 -0.6 Z";
/** Motes of energy drawn in to the heart of the arrow as the suit-up charges. */
const MOTES = Array.from({ length: 10 }, (_, i) => {
  const a = (i / 10) * Math.PI * 2 + (i % 2) * 0.3;
  const r = 17 + (i % 3) * 4;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r, d: (i % 5) * 55 };
});

export function SuperCursor({
  hero,
  state = "rest",
  size = 34,
  badge = false,
  guise,
}: {
  hero: string;
  state?: CursorState;
  size?: number;
  /** Shown as a face in a round chip: centred, without its power. */
  badge?: boolean;
  /** Shade's disguise: another hero's cursor, or an ordinary pointing hand. */
  guise?: HeroId | "hand";
}) {
  const self = heroBy(hero);
  const suit = state === "suit" && !badge;
  const disguise = suit || badge ? undefined : guise;
  const hand = disguise === "hand";
  // In disguise it looks like the hero it copies (a hand has no suit to copy).
  const h = disguise && disguise !== "hand" ? heroBy(disguise) : self;
  const art = CURSOR_ART[h.id];
  const clip = useId();
  const tip = tipOffset(size);
  const origin = `${tip.x}px ${tip.y}px`;
  const handBody = (
    <>
      <path className="super-hand" d={HAND} />
      <path d="M8.8 12.6 V16.4 M12 13.2 V16.8" stroke="#141414" strokeWidth="0.9" strokeLinecap="round" fill="none" />
      <circle className="super-tell" cx="10.6" cy="21" r="1" />
    </>
  );
  const armoured = (
    <>
      <path className="super-arrow" d={ARROW} />
      {suit && (
        <>
          {/* The hologram the suit is built to. */}
          <path className="super-blueprint" d={ARROW} />
          <g className="super-plates">
            {PLATES.map((p) => (
              <path
                key={p.name}
                className="super-plate"
                d={p.d}
                style={{ ["--fx" as string]: p.from[0], ["--fy" as string]: p.from[1], ["--fr" as string]: p.turn, animationDelay: `${p.at}ms, 2000ms` } as CSSProperties}
              />
            ))}
          </g>
        </>
      )}
      <g className="super-armor" clipPath={`url(#${clip})`}>
        {/* A bevel of light down the leading edge, on every suit. */}
        <path d="M5.4 6.6 V22.6" stroke="#fff" strokeWidth="1" opacity="0.4" />
        {art.armor}
      </g>
      {suit && (
        <g clipPath={`url(#${clip})`}>
          {/* The seal: a band of light run down the finished plating. */}
          <path className="super-sweep" d="M-2 0 L2 0 L-8 34 L-12 34 Z" />
        </g>
      )}
      <path className="super-outline" d={ARROW} pathLength={100} />
      {disguise && <path className="super-tell-edge" d={ARROW} />}
    </>
  );
  return (
    <span
      className={`super super-${h.id} super-${state} ${badge ? "super-badge" : ""} ${disguise ? "super-guised" : ""} ${hand ? "super-handed" : ""}`}
      style={{ width: size, height: size, transformOrigin: origin, ["--suit" as string]: h.ink, ["--trim" as string]: h.accent, ["--glow" as string]: glowOf(h) }}
      aria-hidden
    >
      <span className="super-fx" style={{ transformOrigin: origin }}>
        <svg viewBox={`0 0 ${GRID} ${GRID}`} width={size} height={size} overflow="visible">
          {!hand && art.fx}
        </svg>
      </span>
      <span className="super-body" style={{ transformOrigin: origin }}>
        <svg viewBox={`0 0 ${GRID} ${GRID}`} width={size} height={size} overflow="visible">
          <defs>
            <clipPath id={clip}>
              <path d={ARROW} />
            </clipPath>
          </defs>
          {/* A shapeshifter's change ripples through it each time. */}
          <g key={disguise ?? "self"} className={self.id === "shade" && !suit ? "super-morph" : undefined}>
            {hand ? handBody : armoured}
          </g>
          {suit &&
            PLATES.map((p) => (
              <g key={p.name} transform={`translate(${p.weld[0]} ${p.weld[1]})`}>
                <path className="super-weld" d={WELD} style={{ animationDelay: `${p.at + PLATE_MS * 0.8}ms` }} />
              </g>
            ))}
        </svg>
      </span>
      {suit && (
        <span className="super-hud">
          <svg viewBox={`0 0 ${GRID} ${GRID}`} width={size} height={size} overflow="visible">
            <circle className="super-hud-track" cx={HEART.x} cy={HEART.y} r="18" />
            <g transform={`rotate(-90 ${HEART.x} ${HEART.y})`}>
              <circle className="super-hud-ring" cx={HEART.x} cy={HEART.y} r="18" pathLength={100} />
            </g>
            <g className="super-hud-ticks">
              {Array.from({ length: 12 }, (_, i) => (
                <path key={i} d={`M${HEART.x} ${HEART.y - 21} v2.2`} transform={`rotate(${i * 30} ${HEART.x} ${HEART.y})`} />
              ))}
            </g>
            <g transform={`translate(${HEART.x} ${HEART.y})`}>
              {MOTES.map((m, i) => (
                <circle key={i} className="super-mote" r={i % 3 ? 0.7 : 1.1} style={{ ["--px" as string]: m.x, ["--py" as string]: m.y, animationDelay: `${m.d}ms` } as CSSProperties} />
              ))}
              <circle className="super-hud-wave" r="6" />
            </g>
            <circle className="super-hud-done" cx={HEART.x} cy={HEART.y} r="18" />
          </svg>
          <span className="super-hud-label" style={{ left: size * 0.86, top: size * 0.06 }}>
            <span className="super-hud-phase" />
            <span className="super-hud-count" />
          </span>
        </span>
      )}
      {/* The flash of a power or a suit-up, from the tip. */}
      <span className="super-burst" style={{ left: tip.x, top: tip.y }}>
        <svg viewBox="-12 -12 24 24" width={size * 0.9} height={size * 0.9} overflow="visible">
          <g stroke="var(--suit)" strokeWidth="2" strokeLinecap="round">
            {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
              <path key={a} d="M0 -6 V-10.5" transform={`rotate(${a})`} />
            ))}
          </g>
        </svg>
      </span>
      {state === "ko" && <span className="super-stars">✦ ✦ ✦</span>}
    </span>
  );
}
