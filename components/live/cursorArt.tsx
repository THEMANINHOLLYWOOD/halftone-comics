// The heroes' cursors are arrow pointers in armour: the same arrow everyone
// knows, plated in a hero's colours, with their power coming off it (thrusters,
// sparks, a glyph ring...). Drawn on a 32-unit grid; the tip is the hotspot.

import type { ReactNode } from "react";
import type { HeroId } from "@/lib/live/heroes";

/** The pointer itself. */
export const ARROW = "M4 3 L4 25.5 L9.6 20.4 L13.4 29 L17.3 27.3 L13.6 18.9 L21 18.9 Z";
/** The point that clicks, in grid units. */
export const TIP = { x: 4, y: 3 };
export const GRID = 32;

const INK = "#141414";

/**
 * The suit, in the pieces it goes on in. Together they tile the arrow. Each
 * flies in from `from` (grid units away), turning `turn` degrees, starting at
 * `at` ms into the suit-up, and is welded on at `weld` as it lands. The
 * faceplate at the tip closes last.
 */
export const PLATES: { name: string; d: string; from: [number, number]; turn: number; at: number; weld: [number, number] }[] = [
  { name: "stem", d: "M9.6 20.4 L13.4 29 L17.3 27.3 L13.6 18.9 Z", from: [9, 16], turn: 30, at: 380, weld: [11.6, 19.7] },
  { name: "flank", d: "M4 10.5 L8.6 14.6 L9.6 20.4 L4 25.5 Z", from: [-16, 5], turn: -34, at: 560, weld: [6.4, 13] },
  { name: "wing", d: "M14.8 13.1 L21 18.9 L13.6 18.9 Z", from: [17, -3], turn: 38, at: 740, weld: [14.3, 16] },
  { name: "chest", d: "M4 10.5 L10.2 8.8 L14.8 13.1 L13.6 18.9 L9.6 20.4 L8.6 14.6 Z", from: [-3, -14], turn: -16, at: 920, weld: [9.4, 14.6] },
  { name: "faceplate", d: "M4 3 L10.2 8.8 L4 10.5 Z", from: [-9, -16], turn: -44, at: 1120, weld: [7.1, 9.6] },
];
/**
 * Shade's favourite disguise: an ordinary pointing hand, fingertip on the
 * hotspot. Only a glint of magenta gives it away.
 */
export const HAND =
  "M2.4 4.6 C2.4 2.4 5.6 2.4 5.6 4.6 L5.6 12.2 C5.9 10.9 8.6 10.9 8.8 12.6 C9.1 11.4 11.8 11.4 12 13.2 C12.4 12.2 15 12.4 15 14.4 L15 19.6 C15 23.6 12.6 26.4 9.4 26.4 L6.6 26.4 C4.4 26.4 3 25.2 2 23.4 L-1.2 17.6 C-2 16 0 14.6 1.2 15.8 L2.4 17.4 Z";

/** How long one plate takes to fly in. */
export const PLATE_MS = 400;
/** The middle of the arrow, where the suit-up's ring is centred. */
export const HEART = { x: 12, y: 16 };

/** A jet of flame drawn from its nozzle (0, 0) downward; the stylesheet flickers and stretches it. */
function Jet({ x, y, angle, size = 1 }: { x: number; y: number; angle: number; size?: number }) {
  // Tucked a unit under the tail so the flame leaves the armour, not the air beside it.
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${size}) translate(0 -1)`}>
      <g className="super-thrust">
        <ellipse className="super-flame" cx="0" cy="5" rx="4.2" ry="7.5" fill="#29b6f6" opacity="0.28" />
        <path className="super-flame" d="M-3 0 C-3.2 3.6 -1.6 7.4 0 12 C1.6 7.4 3.2 3.6 3 0 Z" fill="#29b6f6" />
        <path className="super-flame super-flame-core" d="M-2 0 C-2.1 2.6 -1 5.2 0 8 C1 5.2 2.1 2.6 2 0 Z" fill="#9be7ff" />
        <path className="super-flame super-flame-core" d="M-1.1 0 C-1.2 1.6 -0.5 3.2 0 4.6 C0.5 3.2 1.2 1.6 1.1 0 Z" fill="#ffffff" />
      </g>
    </g>
  );
}

/** Where the tail of the arrow ends, and the way it points (for jets and trails). */
const TAIL = { x: 15.35, y: 28.15, angle: -23.6 };

interface CursorArt {
  /** Plating drawn on the arrow (clipped to it). */
  armor: ReactNode;
  /** The power, drawn around and behind the arrow. */
  fx: ReactNode;
}

export const CURSOR_ART: Record<HeroId, CursorArt> = {
  // Flight: jets at the tail and the heel, a glowing chest light, white plate seams.
  gale: {
    armor: (
      <>
        <path d="M4 14.4 L10.6 16.1 L17.4 17.4" stroke="#fbfbf9" strokeWidth="1.1" fill="none" />
        <path d="M5.6 7.6 L8.6 10.2" stroke="#fbfbf9" strokeWidth="0.9" strokeLinecap="round" />
        <circle cx="8.3" cy="18.4" r="2.5" fill="#7fdcff" opacity="0.55" className="super-glow" />
        <circle cx="8.3" cy="18.4" r="1.35" fill="#effcff" />
      </>
    ),
    fx: (
      <>
        {/* Wings that unfold with speed, folded away at rest. */}
        <path className="super-wing super-wing-l" d="M5.2 15.5 C1 17 -4.5 21 -8.5 27.5 C-4.6 26.4 -1.2 25.6 2.4 25.2 C0.8 24 3 21.6 5.2 21 Z" />
        <path className="super-wing super-wing-r" d="M15.4 17.4 C20.4 16.6 26.8 18.6 31 22.6 C27.6 22.8 24.4 23 21.4 22.4 C22.2 21.4 19 20.2 15.4 20.2 Z" />
        <Jet x={TAIL.x} y={TAIL.y} angle={TAIL.angle} />
        <Jet x={5.2} y={25.2} angle={8} size={0.62} />
      </>
    ),
  },
  // Speed: a black bolt on yellow plate, speed streaks off the tail, sparks at the tip.
  volt: {
    armor: <path d="M9.4 7.4 L6.4 13.8 L9 13.8 L7 20.4 L12.9 12.4 L10 12.4 L11.8 7.4 Z" fill={INK} />,
    fx: (
      <>
        <g className="super-streaks" stroke="#ffd400" strokeWidth="1.5" strokeLinecap="round">
          <path d="M14.6 30.4 L17.4 36.8" />
          <path d="M11.2 29.4 L13 33.6" />
          <path d="M18.9 28.8 L20.9 33.4" />
        </g>
        <path className="super-spark" d="M1.6 0.4 L0.2 2.4 L1.8 2.4 L0.4 4.6" stroke="#ffd400" strokeWidth="0.9" fill="none" strokeLinejoin="round" />
      </>
    ),
  },
  // Strength: heavy plate with rivets and a stress crack; the press lands with impact lines.
  brick: {
    armor: (
      <>
        <path d="M7.4 10.6 L9.4 12.6 L8.4 14.6 L10.6 16.6" stroke="#7a1a0c" strokeWidth="0.8" fill="none" strokeLinejoin="round" />
        {[
          [5.9, 8],
          [5.9, 19.8],
          [12.4, 15.4],
          [16.8, 17.4],
        ].map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="0.85" fill="#ffd400" stroke={INK} strokeWidth="0.35" />
        ))}
      </>
    ),
    fx: (
      <g className="super-impact" stroke={INK} strokeWidth="1.2" strokeLinecap="round">
        <path d="M23.4 21 L26.6 22.2" />
        <path d="M21.6 24.6 L24 26.8" />
        <path d="M19.2 31 L20.2 34" />
      </g>
    ),
  },
  // Tech: gunmetal plate, cyan circuits, a scan line sweeping down it, a targeting reticle at the tip.
  gearhead: {
    armor: (
      <>
        <path d="M5.4 9 H8 V14 H11 M8 14 V21.4 M11 14 L13.6 16.6" stroke="#00a4d6" strokeWidth="0.85" fill="none" />
        <circle cx="11" cy="14" r="0.9" fill="#7fe0ff" />
        <circle cx="8" cy="21.4" r="0.9" fill="#7fe0ff" />
        <rect className="super-scan" x="2" y="3" width="22" height="1.6" fill="#7fe0ff" opacity="0.6" />
      </>
    ),
    fx: (
      <g className="super-reticle" stroke="#00a4d6" strokeWidth="0.9" fill="none">
        <circle cx={TIP.x} cy={TIP.y} r="5.4" strokeDasharray="2.4 2" />
        <path d={`M${TIP.x} ${TIP.y - 7.4} v2 M${TIP.x} ${TIP.y + 5.4} v2 M${TIP.x - 7.4} ${TIP.y} h2 M${TIP.x + 5.4} ${TIP.y} h2`} />
      </g>
    ),
  },
  // Magic: a gold glyph on violet, a turning rune ring round the tip, a few twinkles.
  hex: {
    armor: (
      <>
        <circle cx="8.6" cy="15.6" r="2.9" stroke="#ffd400" strokeWidth="0.85" fill="none" />
        <path d="M8.6 12.9 L11 17 L6.2 17 Z" stroke="#ffd400" strokeWidth="0.7" fill="none" />
      </>
    ),
    fx: (
      <>
        <circle className="super-runes" cx={TIP.x} cy={TIP.y} r="7.2" stroke="#b77cff" strokeWidth="1" strokeDasharray="1 2.2" fill="none" />
        <path className="super-twinkle" d="M22.4 9 l0.7 1.7 1.7 0.7 -1.7 0.7 -0.7 1.7 -0.7 -1.7 -1.7 -0.7 1.7 -0.7 z" fill="#ffd400" />
        <path className="super-twinkle super-twinkle-late" d="M-1.6 15 l0.5 1.2 1.2 0.5 -1.2 0.5 -0.5 1.2 -0.5 -1.2 -1.2 -0.5 1.2 -0.5 z" fill="#b77cff" />
      </>
    ),
  },
  // Stealth: black plate edged in magenta, eye slits, afterimages trailing behind.
  shade: {
    armor: (
      <>
        <path d="M5.7 7 L18.1 17.8" stroke="#e4007c" strokeWidth="0.9" />
        <path d="M6.2 11.4 L8.8 12.4" stroke="#e4007c" strokeWidth="0.9" strokeLinecap="round" />
      </>
    ),
    fx: (
      <g className="super-ghosts">
        <path d={ARROW} fill="#e4007c" opacity="0.3" />
        <path d={ARROW} fill="#e4007c" opacity="0.13" />
      </g>
    ),
  },
  // Storm: wave lines on deep blue, arcs of lightning crackling along the edges.
  splash: {
    armor: (
      <>
        <path d="M4.4 12.4 q1.8 -1.4 3.6 0 t3.6 0" stroke="#7fe0ff" strokeWidth="0.9" fill="none" />
        <path d="M4.4 16.6 q1.8 -1.4 3.6 0 t3.6 0 t3.6 0" stroke="#7fe0ff" strokeWidth="0.9" fill="none" />
      </>
    ),
    fx: (
      <g stroke="#7fe0ff" strokeWidth="1" fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path className="super-arc" d="M9 4.6 L11.6 6.2 L10.4 7.4 L13.8 9.6 L12.6 10.8 L16.4 13.4" />
        <path className="super-arc super-arc-late" d="M2 9 L0.6 12 L2.2 12.8 L0.4 16.4 L2 17.4 L0.8 21" />
      </g>
    ),
  },
  // Nature: a leaf vein on green plate, a vine curling off the tail with a flower.
  bloom: {
    armor: (
      <>
        <path d="M4.6 22.4 C7.2 18.4 6.4 14.4 9.4 11.2" stroke="#1d6b2c" strokeWidth="0.9" fill="none" />
        <path d="M7 16.4 C8.8 16.2 10.2 15 10.8 13.6 C9 13.6 7.6 14.6 7 16.4 Z" fill="#7bd38a" />
      </>
    ),
    fx: (
      <g className="super-vine">
        <path d="M15.6 28.6 C17.4 31.4 20.6 31 21 28.6 C21.3 26.8 19.2 26.4 18.8 27.8" stroke="#2f9e44" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        <path d="M17.2 31.2 C16 32.8 16.6 34.4 18.2 34 C18.6 32.8 18.2 31.8 17.2 31.2 Z" fill="#2f9e44" />
        <g transform="translate(22.4 26.2)">
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy="-1.5" rx="1" ry="1.5" fill="#e4007c" transform={`rotate(${a})`} />
          ))}
          <circle r="0.9" fill="#ffd400" />
        </g>
      </g>
    ),
  },
  // Grapple lines: a reel and a coiled cable on burnt-orange plate; a hooked line dangles from the tail.
  tether: {
    armor: (
      <>
        <path d="M5.6 9.4 L12.4 15.8 M5.2 15.2 L10 19.6" stroke="#1e293b" strokeWidth="0.9" strokeLinecap="round" />
        <circle cx="8.4" cy="14.4" r="1.7" fill="#1e293b" />
        <circle cx="8.4" cy="14.4" r="0.6" fill="#ffb38a" />
      </>
    ),
    fx: (
      <g className="super-cable">
        <path d="M15.4 28.4 C16.4 31 14.2 33 15.6 35.6" stroke="#1e293b" strokeWidth="0.9" fill="none" strokeLinecap="round" />
        <path d="M15.6 35.6 c1.6 0.2 2 1.9 0.7 2.7 M15.6 35.6 c-1.4 0.4 -1.6 1.9 -0.4 2.5" stroke="#1e293b" strokeWidth="0.9" fill="none" strokeLinecap="round" />
      </g>
    ),
  },
  // Storm: a pale crack of lightning on storm-slate plate; a thundercloud hangs over the tip, striking.
  thunderhead: {
    armor: (
      <>
        <path d="M10.6 7.8 L7.6 13.4 L10.4 13.6 L7.8 20" stroke="#bfe3ff" strokeWidth="1.1" fill="none" strokeLinejoin="round" />
        <circle cx="5.9" cy="8.4" r="0.7" fill="#bfe3ff" />
        <circle cx="12.6" cy="16" r="0.7" fill="#bfe3ff" />
      </>
    ),
    fx: (
      <>
        <g className="super-cloud">
          <ellipse cx="2.4" cy="-2.4" rx="3.2" ry="2.1" fill="#8ea2bf" stroke={INK} strokeWidth="0.5" />
          <ellipse cx="6.2" cy="-3.4" rx="3.4" ry="2.5" fill="#a9badb" stroke={INK} strokeWidth="0.5" />
          <ellipse cx="9.4" cy="-2" rx="2.6" ry="1.8" fill="#8ea2bf" stroke={INK} strokeWidth="0.5" />
        </g>
        <path className="super-arc" d="M6 -1 L4.6 0.8 L5.8 1.2 L4.2 2.8" stroke="#3b6fd8" strokeWidth="1" fill="none" strokeLinejoin="round" />
      </>
    ),
  },
  // Rings: an amber rune on bronze; two rings of sparks turn opposite ways round the tip.
  sigil: {
    armor: (
      <>
        <circle cx="8.6" cy="15" r="2.8" stroke="#fde68a" strokeWidth="0.8" fill="none" />
        <path d="M8.6 11.6 V18.4 M5.2 15 H12" stroke="#fde68a" strokeWidth="0.7" />
      </>
    ),
    fx: (
      <>
        <circle className="super-runes" cx={TIP.x} cy={TIP.y} r="6.8" stroke="#f59e0b" strokeWidth="1.1" strokeDasharray="0.6 1.6" fill="none" />
        <circle className="super-runes super-runes-rev" cx={TIP.x} cy={TIP.y} r="4.4" stroke="#fbbf24" strokeWidth="0.8" strokeDasharray="2.2 1.4" fill="none" />
      </>
    ),
  },
  // The strongest: a gold chevron on white plate; a teal cape streams behind it, and its eyes glint gold.
  paragon: {
    armor: (
      <>
        <path d="M5.6 11.2 L8.9 14.2 L12.4 11.8" stroke="#c9971a" strokeWidth="1.3" fill="none" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M5.6 15.4 L8.9 18.4 L12.4 16" stroke="#c9971a" strokeWidth="0.8" fill="none" strokeLinejoin="round" opacity="0.7" />
      </>
    ),
    fx: (
      <>
        <path className="super-cape" d="M4.6 8.6 C0.6 12.4 -1.8 19.6 -1 26.6 C1 25.6 3 26 5.2 24.6 Z" fill="#0f5e6b" stroke={INK} strokeWidth="0.7" strokeLinejoin="round" />
        <circle className="super-eyes" cx={TIP.x + 0.6} cy={TIP.y + 2.2} r="1.3" fill="#ffd94d" />
      </>
    ),
  },
  // The villain: a crimson stripe on near-black plate; a crimson cape, and eyes that burn red.
  sovereign: {
    armor: (
      <>
        <path d="M5.4 8.4 L17.8 18.4" stroke="#dc2626" strokeWidth="1.3" />
        <path d="M5.2 12.6 L9.6 16.2" stroke="#cbd5e1" strokeWidth="0.7" />
      </>
    ),
    fx: (
      <>
        <path className="super-cape" d="M4.6 8.6 C0.6 12.4 -1.8 19.6 -1 26.6 C1 25.6 3 26 5.2 24.6 Z" fill="#7f1d1d" stroke={INK} strokeWidth="0.7" strokeLinejoin="round" />
        <circle className="super-eyes super-eyes-red" cx={TIP.x + 0.6} cy={TIP.y + 2.2} r="1.4" fill="#ff3b3b" />
      </>
    ),
  },
  // Night: a slate seam on charcoal; a scalloped cape spreads into a glide with speed.
  nocturne: {
    armor: <path d="M5.6 9.6 C7.6 12 9.4 13.4 12.4 14.6 M5.4 14.8 C6.8 16.6 8 17.6 10 18.6" stroke="#94a3b8" strokeWidth="0.8" fill="none" />,
    fx: (
      <>
        <path className="super-wing super-glide-l" d="M5.2 14.2 C1 15.2 -4 18.4 -8 24.2 L-6.2 23.6 L-5.4 25.8 L-3.4 24.4 L-2.4 26.4 L-0.4 24.8 L1.6 25.8 C1.8 21.6 3.4 17.6 5.2 16.6 Z" />
        <path className="super-wing super-glide-r" d="M15.4 17.6 C20 16.8 26 18.4 30.6 22 L28.8 22.4 L29.2 24.4 L27 23.4 L26.6 25.4 L24.6 23.8 L22.4 24.2 C21.6 21.6 18.8 20 15.4 20 Z" />
      </>
    ),
  },
  // Insect armour: violet shell segments on deep teal; wing-cases open with speed, blades spring out on a hit.
  carapace: {
    armor: (
      <>
        <path d="M4.4 10.6 Q9 9.4 11.4 11.6 M4.4 15 Q9.6 13.6 14.4 15.4 M4.4 19.6 Q8 18.4 11 19.6" stroke="#c084fc" strokeWidth="0.8" fill="none" />
        <circle cx="7" cy="7.4" r="0.8" fill="#e9d5ff" />
      </>
    ),
    fx: (
      <>
        <ellipse className="super-wing super-elytra-l" cx="1.8" cy="17.4" rx="2.6" ry="6.4" transform="rotate(18 1.8 17.4)" fill="#134e4a" stroke="#c084fc" strokeWidth="0.6" />
        <ellipse className="super-wing super-elytra-r" cx="17.4" cy="22.6" rx="2.4" ry="5.6" transform="rotate(-48 17.4 22.6)" fill="#134e4a" stroke="#c084fc" strokeWidth="0.6" />
        <g className="super-blades" fill="#e9d5ff" stroke={INK} strokeWidth="0.5">
          <path d="M3.2 12 L-1.6 10.2 L3.2 14.2 Z" />
          <path d="M18.6 18.8 L23.6 17 L19.6 20.4 Z" />
        </g>
      </>
    ),
  },
  // Animals: an orange paw on olive; it rides along as a cat at rest, a bird at speed, a charging rhino on a press.
  menagerie: {
    armor: (
      <>
        <circle cx="8.4" cy="16" r="1.7" fill="#f97316" />
        <circle cx="6.4" cy="13.4" r="0.75" fill="#f97316" />
        <circle cx="8" cy="12.4" r="0.75" fill="#f97316" />
        <circle cx="9.8" cy="13" r="0.75" fill="#f97316" />
      </>
    ),
    fx: (
      <g fill="#65a30d" stroke={INK} strokeWidth="0.6" strokeLinejoin="round">
        <g className="super-animal super-animal-cat">
          <path d="M17.4 27.4 c0 -2 1 -3.4 2.4 -3.6 l0.6 -1.7 0.9 1.5 h1.2 l0.9 -1.5 0.6 1.7 c1.4 0.2 2.4 1.6 2.4 3.6 c0 2 -1.6 3 -4.4 3 s-4.6 -1 -4.6 -3z" />
          <path d="M26.4 28.6 c2 0.2 2.6 -1.6 1.6 -3" fill="none" />
        </g>
        <path className="super-animal super-animal-bird" d="M16.4 27.6 q3 -3.6 5.4 -0.4 q2.4 -3.2 5.6 0.2 q-2.8 -1 -5.6 1.4 q-2.6 -2.4 -5.4 -1.2z" />
        <g className="super-animal super-animal-rhino">
          <path d="M15.6 26.4 h7.6 l2.2 -2 1.6 1 -1 1.6 h0.8 v2.2 h-1.6 v1.6 h-2 v-1.6 h-4 v1.6 h-2 v-1.6 h-1.6z" />
          <path d="M25.6 24.6 l2.6 -1.6 -0.6 2.2z" fill="#f4f1e8" />
        </g>
      </g>
    ),
  },
  // The lawman: a silver star badge on saddle-brown; smoke curls from the tip after a shot.
  marshal: {
    armor: (
      <>
        <path d="M8.6 11.6 l0.9 1.9 2.1 0.3 -1.5 1.4 0.4 2.1 -1.9 -1 -1.9 1 0.4 -2.1 -1.5 -1.4 2.1 -0.3z" fill="#e5e7eb" stroke={INK} strokeWidth="0.4" />
        <path d="M4.6 21.6 L8.8 18.2" stroke="#5c4530" strokeWidth="0.9" />
      </>
    ),
    fx: (
      <g className="super-smoke" fill="none" stroke="#9ca3af" strokeWidth="0.9" strokeLinecap="round">
        <path d="M3.6 1.6 c-1.4 -1.4 0.6 -2.4 -0.4 -4" />
        <path d="M5.2 1 c1 -1.6 -0.8 -2.4 0.6 -4.2" />
      </g>
    ),
  },
  // Noir: pen hatching in white on ink-black; ink drips from the tail.
  inkwell: {
    armor: (
      <>
        <path d="M5.4 12.6 L9.4 8.8 M5.4 16.6 L11.6 10.8 M5.4 20.6 L13.8 12.8 M8.4 21.4 L15.4 15" stroke="#f4f1e8" strokeWidth="0.55" />
      </>
    ),
    fx: (
      <g fill="#141414">
        <path className="super-drip" d="M15.4 28.6 c0.9 1.6 1.2 2.6 0 3.2 c-1.2 -0.6 -0.9 -1.6 0 -3.2z" />
        <path className="super-drip super-drip-late" d="M12 26.4 c0.7 1.3 1 2.1 0 2.6 c-1 -0.5 -0.7 -1.3 0 -2.6z" />
      </g>
    ),
  },
  // The ninja: an amber swirl on indigo; a shadow double follows a step behind, and an orb spins at the tip on a target.
  kunai: {
    armor: (
      <>
        <path d="M8.6 15.4 m-2.4 0 a2.4 2.4 0 1 1 2.4 2.4 a1.4 1.4 0 1 1 1.4 -1.4" stroke="#f59e0b" strokeWidth="0.9" fill="none" strokeLinecap="round" />
        <path d="M5.2 9.2 L8.4 10.4" stroke="#f59e0b" strokeWidth="0.8" strokeLinecap="round" />
      </>
    ),
    fx: (
      <>
        <path className="super-clone" d={ARROW} fill="#3730a3" opacity="0.28" />
        <g className="super-orb">
          <circle cx={TIP.x} cy={TIP.y} r="3.2" fill="#93c5fd" opacity="0.5" />
          <path d={`M${TIP.x - 2.6} ${TIP.y} a2.6 2.6 0 0 1 5.2 0 M${TIP.x + 2.2} ${TIP.y + 1} a2 2 0 0 1 -4 0`} stroke="#eff6ff" strokeWidth="0.7" fill="none" />
        </g>
      </>
    ),
  },
};
