// What a hero's power looks like where it lands: on a control they press, on
// the comic, or on another hero. One drawing each, centred on the point of
// impact (0, 0); the stylesheet throws the pieces outward.

import type { ReactNode } from "react";
import { glowOf, heroBy, type HeroId } from "@/lib/live/heroes";

const INK = "#141414";

/** `n` copies of something, turned evenly around the centre. */
function around(n: number, offset: number, draw: (i: number) => ReactNode) {
  return Array.from({ length: n }, (_, i) => (
    <g key={i} transform={`rotate(${(360 / n) * i + offset})`}>
      {draw(i)}
    </g>
  ));
}

function star(points: number, outer: number, inner: number) {
  const d: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI / points) * i - Math.PI / 2;
    d.push(`${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`);
  }
  return `M${d.join(" L")} Z`;
}

const BOLT = "M0 -8 L3.2 -14 L-1.4 -16.6 L2.6 -25";

const ART: Record<HeroId, ReactNode> = {
  // Lightning forks out from the point.
  volt: (
    <>
      <circle className="imp-flash" r="10" fill="#fff6b0" />
      {around(6, 12, () => (
        <>
          <path className="imp-ray" d={BOLT} fill="none" stroke={INK} strokeWidth="4.4" strokeLinejoin="round" strokeLinecap="round" />
          <path className="imp-ray" d={BOLT} fill="none" stroke="#ffd400" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        </>
      ))}
    </>
  ),
  // A repulsor blast: rings of air punched outward.
  gale: (
    <>
      <circle className="imp-flash" r="8" fill="#e6f9ff" />
      {[0, 1, 2].map((i) => (
        <circle key={i} className="imp-ring" style={{ animationDelay: `${i * 90}ms` }} r="9" fill="none" stroke="#29b6f6" strokeWidth={3.2 - i * 0.9} />
      ))}
      {around(8, 0, () => (
        <path className="imp-ray" d="M0 -12 V-21" stroke="#9be7ff" strokeWidth="1.8" strokeLinecap="round" />
      ))}
    </>
  ),
  // A punch that cracks the surface and kicks up dust.
  brick: (
    <>
      <circle className="imp-ring" r="8" fill="none" stroke="#d6321a" strokeWidth="2.8" />
      {around(7, 8, () => (
        <path className="imp-crack" pathLength={1} d="M0 -4 L2.2 -9.5 L-1.2 -13.5 L1.8 -21" fill="none" stroke={INK} strokeWidth="1.7" strokeLinejoin="round" />
      ))}
      {around(5, 30, (i) => (
        <circle className="imp-dust" cy="-9" r={3.4 - (i % 2) * 0.8} fill="#d9d3c6" stroke={INK} strokeWidth="0.8" />
      ))}
    </>
  ),
  // A target lock: brackets clamp onto the point and a crosshair fires.
  gearhead: (
    <>
      <path className="imp-lock" d="M-14 -8 V-14 H-8 M8 -14 H14 V-8 M14 8 V14 H8 M-8 14 H-14 V8" stroke="#00a4d6" strokeWidth="2.2" fill="none" />
      <path className="imp-cross" d="M-22 0 H-7 M7 0 H22 M0 -22 V-7 M0 7 V22" stroke="#00a4d6" strokeWidth="1.3" />
      <circle className="imp-ring" r="6" fill="none" stroke="#7fe0ff" strokeWidth="1.6" />
      <circle className="imp-flash" r="3" fill="#7fe0ff" />
    </>
  ),
  // A glyph circle opens and turns.
  hex: (
    <>
      <g className="imp-glyph" fill="none" strokeWidth="1.6">
        <circle r="16" stroke="#b77cff" strokeDasharray="2 3" />
        <circle r="11" stroke="#b77cff" />
        <path d="M0 -11 L9.5 5.5 L-9.5 5.5 Z" stroke="#ffd400" />
      </g>
      {around(5, 0, () => (
        <path className="imp-twinkle" d="M0 -24 l1 2.4 2.4 1 -2.4 1 -1 2.4 -1 -2.4 -2.4 -1 2.4 -1z" fill="#ffd400" />
      ))}
    </>
  ),
  // A splat of shadow, edged in magenta, with drops flung off.
  shade: (
    <>
      <path
        className="imp-splat"
        d="M0 -13 C5 -14 6 -7 11 -8 C15 -8 13 -2 12 1 C11 6 16 9 10 12 C5 14 3 9 -1 12 C-6 15 -9 10 -10 6 C-13 4 -15 -1 -11 -4 C-8 -7 -6 -12 0 -13 Z"
        fill={INK}
        stroke="#e4007c"
        strokeWidth="1.3"
      />
      {around(4, 40, (i) => (
        <circle className="imp-drop" cy="-17" r={2.4 - (i % 2) * 0.9} fill={INK} />
      ))}
      <circle className="imp-ring" r="12" fill="none" stroke="#e4007c" strokeWidth="1.4" />
    </>
  ),
  // A strike from above, rippling out like water.
  splash: (
    <>
      <ellipse className="imp-ripple" rx="12" ry="5" fill="none" stroke="#0a7ccf" strokeWidth="2.3" />
      <ellipse className="imp-ripple imp-late" rx="12" ry="5" fill="none" stroke="#7fe0ff" strokeWidth="1.4" />
      <path className="imp-bolt" d="M-3 -27 L2 -15 L-2 -13 L2.5 -1" fill="none" stroke="#7fe0ff" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      {around(6, 0, () => (
        <path className="imp-drop" d="M0 -14 c1.6 2.4 1.6 4 0 4.6 c-1.6 -0.6 -1.6 -2.2 0 -4.6z" fill="#0a7ccf" />
      ))}
    </>
  ),
  // A flower bursts open and its petals swirl away.
  bloom: (
    <>
      {around(6, 0, (i) => (
        <ellipse className="imp-petal" cy="-8" rx="3" ry="5" fill={i % 2 ? "#ff5fa8" : "#e4007c"} stroke={INK} strokeWidth="0.6" />
      ))}
      {around(2, 90, () => (
        <path className="imp-petal" d="M0 -6 C3 -9 3 -14 0 -17 C-3 -14 -3 -9 0 -6 Z" fill="#2f9e44" />
      ))}
      <circle className="imp-flash" r="3.4" fill="#ffd400" stroke={INK} strokeWidth="0.6" />
    </>
  ),
  // A hook bites, the line snaps taut, and a jolt goes down it.
  tether: (
    <>
      <circle className="imp-flash" r="8" fill="#ffd2bf" />
      {around(6, 10, () => (
        <path className="imp-ray" d="M0 -8 V-20" stroke="#1e293b" strokeWidth="1.2" strokeLinecap="round" />
      ))}
      <path className="imp-bolt" d="M-6 -6 L-1 -2 L-4 0 L3 6" fill="none" stroke="#facc15" strokeWidth="1.8" strokeLinejoin="round" />
      <path className="imp-lock" d="M0 -9 c4 0 6 3 4 6 M0 -9 c-4 0 -6 3 -4 6" fill="none" stroke="#c2410c" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  // Lightning straight down onto it, and a thunderclap.
  thunderhead: (
    <>
      <circle className="imp-flash" r="12" fill="#e6f2ff" />
      <path className="imp-bolt" d="M-2 -30 L3 -16 L-2 -14 L4 -2" fill="none" stroke={INK} strokeWidth="4.2" strokeLinejoin="round" strokeLinecap="round" />
      <path className="imp-bolt" d="M-2 -30 L3 -16 L-2 -14 L4 -2" fill="none" stroke="#bfe3ff" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <circle className="imp-ring" r="9" fill="none" stroke="#3b6fd8" strokeWidth="2.6" />
      {around(8, 22, () => (
        <path className="imp-ray" d="M0 -12 V-18" stroke="#8ea2bf" strokeWidth="1.6" strokeLinecap="round" />
      ))}
    </>
  ),
  // A ring gate opens on it, spokes turning.
  sigil: (
    <>
      <g className="imp-glyph" fill="none" strokeWidth="1.5">
        <circle r="17" stroke="#f59e0b" strokeDasharray="1 2.4" />
        <circle r="12" stroke="#d97706" />
        <path d="M0 -12 V12 M-12 0 H12 M-8.5 -8.5 L8.5 8.5 M8.5 -8.5 L-8.5 8.5" stroke="#fbbf24" strokeWidth="0.9" />
      </g>
      {around(6, 0, () => (
        <path className="imp-twinkle" d="M0 -23 l1 2.4 2.4 1 -2.4 1 -1 2.4 -1 -2.4 -2.4 -1 2.4 -1z" fill="#f59e0b" />
      ))}
    </>
  ),
  // A gaze of sunlight: rings of heat and a white-gold flare.
  paragon: (
    <>
      <circle className="imp-flash" r="10" fill="#fff8dc" />
      {[0, 1].map((i) => (
        <circle key={i} className="imp-ring" style={{ animationDelay: `${i * 110}ms` }} r="8" fill="none" stroke="#c9971a" strokeWidth={2.6 - i} />
      ))}
      {around(10, 0, () => (
        <path className="imp-ray" d="M0 -11 V-20" stroke="#ffd94d" strokeWidth="1.6" strokeLinecap="round" />
      ))}
    </>
  ),
  // A red glare that scorches and cracks where it lands.
  sovereign: (
    <>
      <circle className="imp-flash" r="9" fill="#ffb4b4" />
      <circle className="imp-ring" r="9" fill="none" stroke="#dc2626" strokeWidth="2.8" />
      {around(6, 14, () => (
        <path className="imp-crack" pathLength={1} d="M0 -5 L2 -10 L-1 -14 L1.6 -20" fill="none" stroke="#7f1d1d" strokeWidth="1.5" strokeLinejoin="round" />
      ))}
    </>
  ),
  // Crescent slashes across it.
  nocturne: (
    <>
      <circle className="imp-flash" r="7" fill="#cbd5e1" />
      {[-9, 0, 9].map((y, i) => (
        <path key={i} className="imp-ray" style={{ animationDelay: `${i * 50}ms` }} d={`M-16 ${y - 6} Q0 ${y + 6} 16 ${y - 6}`} fill="none" stroke="#2b2f3a" strokeWidth="2.2" strokeLinecap="round" />
      ))}
    </>
  ),
  // A shell-cannon blast: a hex lock, a burst of violet.
  carapace: (
    <>
      <circle className="imp-flash" r="9" fill="#f3e8ff" />
      <path className="imp-lock" d="M0 -14 L12 -7 L12 7 L0 14 L-12 7 L-12 -7 Z" fill="none" stroke="#c084fc" strokeWidth="2" strokeLinejoin="round" />
      <circle className="imp-ring" r="7" fill="none" stroke="#0f766e" strokeWidth="2.2" />
      {around(6, 30, () => (
        <path className="imp-ray" d="M0 -16 L1.6 -21 L-1.6 -21 Z" fill="#c084fc" />
      ))}
    </>
  ),
  // Claw marks, and fur and feathers flying.
  menagerie: (
    <>
      {[-6, 0, 6].map((x, i) => (
        <path key={i} className="imp-ray" style={{ animationDelay: `${i * 40}ms` }} d={`M${x - 4} -14 L${x + 4} 14`} stroke="#c2410c" strokeWidth="2.4" strokeLinecap="round" />
      ))}
      {around(5, 20, (i) => (
        <ellipse className="imp-petal" cy="-9" rx="2" ry="4" fill={i % 2 ? "#65a30d" : "#f97316"} stroke={INK} strokeWidth="0.5" />
      ))}
    </>
  ),
  // A bullet hole, cracks round it, sparks off the ricochet.
  marshal: (
    <>
      <circle className="imp-flash" r="6" fill="#fff4c2" />
      {around(6, 5, () => (
        <path className="imp-crack" pathLength={1} d="M0 -3 L1.6 -8 L-0.8 -11 L1 -16" fill="none" stroke={INK} strokeWidth="1.2" strokeLinejoin="round" />
      ))}
      <circle r="2.6" fill={INK} />
      {around(4, 40, () => (
        <path className="imp-ray" d="M0 -6 L0 -12" stroke="#facc15" strokeWidth="1.4" strokeLinecap="round" />
      ))}
    </>
  ),
  // A splat of ink, flung drops, a glint of white.
  inkwell: (
    <>
      <path
        className="imp-splat"
        d="M0 -12 C5 -13 6 -6 11 -7 C14 -7 12 -1 11 2 C10 7 15 10 9 12 C4 13 2 8 -2 11 C-7 14 -10 9 -11 5 C-14 2 -14 -2 -10 -5 C-7 -8 -6 -11 0 -12 Z"
        fill={INK}
      />
      <path className="imp-splat" d="M-3 -6 c2 -1 4 0 4 2" fill="none" stroke="#f4f1e8" strokeWidth="1" strokeLinecap="round" />
      {around(5, 30, (i) => (
        <circle className="imp-drop" cy="-17" r={2.2 - (i % 2) * 0.8} fill={INK} />
      ))}
    </>
  ),
  // A spinning orb hits, leaves whirl, and the double vanishes in a puff.
  kunai: (
    <>
      <circle className="imp-ring" r="10" fill="none" stroke="#a5b4fc" strokeWidth="3" opacity="0.7" />
      <g className="imp-glyph" fill="none" stroke="#3b82f6" strokeWidth="1.6" strokeLinecap="round">
        <path d="M-8 0 a8 8 0 0 1 16 0 M6 3 a6 6 0 0 1 -12 0 M-4 -1 a4 4 0 0 1 8 0" />
      </g>
      {around(5, 10, () => (
        <path className="imp-petal" d="M0 -8 C3 -11 3 -15 0 -18 C-3 -15 -3 -11 0 -8 Z" fill="#4d7c0f" />
      ))}
    </>
  ),
};

/** A hero's power landing, centred where it lands. */
export function Impact({ hero, size = 84 }: { hero: HeroId; size?: number }) {
  return (
    <svg className={`impact impact-${hero}`} viewBox="-30 -30 60 60" width={size} height={size} overflow="visible" aria-hidden>
      {ART[hero]}
    </svg>
  );
}

/** Two heroes colliding: a starburst in both their colours. */
export function Clash({ a, b }: { a: HeroId; b: HeroId }) {
  return (
    <svg className="clash" viewBox="-40 -40 80 80" width={150} height={150} overflow="visible" aria-hidden>
      <path className="clash-star" d={star(12, 36, 19)} fill="#ffd400" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path className="clash-star clash-inner" d={star(9, 21, 12)} fill={heroBy(a).ink} stroke={INK} strokeWidth="1.4" strokeLinejoin="round" />
      <circle className="clash-ring" r="16" fill="none" stroke={glowOf(heroBy(b))} strokeWidth="3" />
      <circle className="clash-ring clash-late" r="16" fill="none" stroke={glowOf(heroBy(a))} strokeWidth="2" />
    </svg>
  );
}

/** Someone arriving: a ring and streaks, in their colour, where they come in. */
export function Warp({ hero }: { hero: HeroId }) {
  const glow = glowOf(heroBy(hero));
  return (
    <svg className="warp" viewBox="-20 -20 40 40" width={70} height={70} overflow="visible" aria-hidden>
      <circle className="warp-ring" r="7" fill="none" stroke={glow} strokeWidth="1.8" />
      {around(6, 15, () => (
        <path className="warp-streak" d="M0 -9 V-17" stroke={glow} strokeWidth="1.4" strokeLinecap="round" />
      ))}
    </svg>
  );
}
