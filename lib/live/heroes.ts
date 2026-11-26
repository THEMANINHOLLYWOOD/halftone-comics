// The cast of original heroes every visitor plays as (one is dealt at random
// on arrival). Their types sit on a wheel: each beats the three after it and
// loses to the three before; straight across, or two of a kind, is a coin toss.

export type HeroType = "speed" | "flight" | "power" | "tech" | "magic" | "stealth" | "elemental" | "nature";
export type HeroId =
  | "volt"
  | "gale"
  | "brick"
  | "gearhead"
  | "hex"
  | "shade"
  | "splash"
  | "bloom"
  | "tether"
  | "thunderhead"
  | "sigil"
  | "paragon"
  | "sovereign"
  | "nocturne"
  | "carapace"
  | "menagerie"
  | "marshal"
  | "inkwell"
  | "kunai";

/**
 * What a hero's cursor does to the comic on a tap: rip a bag open, blast or
 * dash to the next comic, strike or grab a page over, scan it full size,
 * open a portal to the index, or blink back.
 */
export type Power =
  | "rip"
  | "blast"
  | "strike"
  | "grab"
  | "dash"
  | "scan"
  | "portal"
  | "blink"
  | "grapple"
  | "hammer"
  | "warp"
  | "beam"
  | "glare"
  | "crescent"
  | "cannon"
  | "morph"
  | "ricochet"
  | "ink"
  | "clone";

export interface Hero {
  id: HeroId;
  name: string;
  type: HeroType;
  /** Suit colour and trim. */
  ink: string;
  accent: string;
  /** The colour of their HUD lines, when the suit colour would not read on paper. */
  glow?: string;
  /** The lettered sound of their move. */
  sfx: string;
  /** What they do while making a comic. */
  job: string;
  /** Their cursor's signature move on the comics, and what it is called. */
  power: Power;
  move: string;
}

export const HEROES: Hero[] = [
  { id: "volt", name: "Volt", type: "speed", ink: "#ffd400", accent: "#141414", sfx: "ZAP!", job: "pencilling", power: "dash", move: "Lightning dash" },
  { id: "gale", name: "Gale", type: "flight", ink: "#00a4d6", accent: "#fbfbf9", sfx: "WHOOSH!", job: "inking", power: "blast", move: "Thruster blast" },
  { id: "brick", name: "Brick", type: "power", ink: "#d6321a", accent: "#ffd400", sfx: "POW!", job: "laying out panels", power: "rip", move: "Titan grip" },
  { id: "gearhead", name: "Gearhead", type: "tech", ink: "#6a6a65", accent: "#00a4d6", sfx: "BZZT!", job: "lettering", power: "scan", move: "Visor scan" },
  { id: "hex", name: "Hex", type: "magic", ink: "#7b2fbe", accent: "#ffd400", sfx: "FWOOM!", job: "writing the script", power: "portal", move: "Glyph portal" },
  { id: "shade", name: "Shade", type: "stealth", ink: "#141414", accent: "#e4007c", sfx: "BLINK!", job: "spotting blacks", power: "blink", move: "Shadow blink" },
  { id: "splash", name: "Splash", type: "elemental", ink: "#0a7ccf", accent: "#7fe0ff", sfx: "KRAKOOM!", job: "colouring", power: "strike", move: "Storm strike" },
  { id: "bloom", name: "Bloom", type: "nature", ink: "#2f9e44", accent: "#e4007c", sfx: "THWIP!", job: "painting the poster", power: "grab", move: "Vine grab" },
  { id: "tether", name: "Tether", type: "speed", ink: "#c2410c", accent: "#1e293b", sfx: "THWACK!", job: "ruling the panel borders", power: "grapple", move: "Grapple line" },
  { id: "thunderhead", name: "Thunderhead", type: "elemental", ink: "#4b5d7a", accent: "#bfe3ff", glow: "#3b6fd8", sfx: "KRA-KOOM!", job: "hammering out the plot", power: "hammer", move: "Storm maul" },
  { id: "sigil", name: "Sigil", type: "magic", ink: "#b45309", accent: "#fde68a", glow: "#d97706", sfx: "VWOOM!", job: "drawing the scene changes", power: "warp", move: "Ring gate" },
  { id: "paragon", name: "Paragon", type: "power", ink: "#f4f1e8", accent: "#c9971a", glow: "#b8860b", sfx: "FWOOSH!", job: "lifting the heavy scenes", power: "beam", move: "Sun gaze" },
  { id: "sovereign", name: "Sovereign", type: "flight", ink: "#1c1c2e", accent: "#dc2626", glow: "#dc2626", sfx: "VRRZZT!", job: "taking all the credit", power: "glare", move: "Red glare" },
  { id: "nocturne", name: "Nocturne", type: "stealth", ink: "#2b2f3a", accent: "#94a3b8", glow: "#5b6b86", sfx: "SHHNK!", job: "lighting the night scenes", power: "crescent", move: "Crescent throw" },
  { id: "carapace", name: "Carapace", type: "tech", ink: "#0f766e", accent: "#c084fc", sfx: "VZZRAK!", job: "armouring the action", power: "cannon", move: "Shell cannon" },
  { id: "menagerie", name: "Menagerie", type: "nature", ink: "#65a30d", accent: "#f97316", sfx: "RAWRR!", job: "drawing the animals", power: "morph", move: "Wild shift" },
  { id: "marshal", name: "Marshal", type: "speed", ink: "#8b6b4a", accent: "#e5e7eb", sfx: "BLAM!", job: "keeping the panels in line", power: "ricochet", move: "Ricochet shot" },
  { id: "inkwell", name: "Inkwell", type: "stealth", ink: "#141414", accent: "#f4f1e8", glow: "#3f3f46", sfx: "SPLORT!", job: "spotting the shadows", power: "ink", move: "Ink splash" },
  { id: "kunai", name: "Kunai", type: "magic", ink: "#3730a3", accent: "#f59e0b", glow: "#4f46e5", sfx: "POOF!", job: "cutting the panels", power: "clone", move: "Shadow double" },
];

const WHEEL: HeroType[] = ["speed", "flight", "power", "tech", "magic", "stealth", "elemental", "nature"];

export function heroBy(id: string | null | undefined): Hero {
  return HEROES.find((h) => h.id === id) ?? HEROES[0];
}

/** A hero's colour for lines drawn over the page (their HUD), picked to read on paper. */
export function glowOf(hero: Hero): string {
  if (hero.glow) return hero.glow;
  return hero.id === "shade" || hero.id === "gearhead" ? hero.accent : hero.ink;
}

export function randomHero(): HeroId {
  return HEROES[Math.floor(Math.random() * HEROES.length)].id;
}

/** Who wins when two heroes meet: "a" or "b". */
export function fightOutcome(a: HeroId, b: HeroId, roll: number): "a" | "b" {
  const d = (WHEEL.indexOf(heroBy(b).type) - WHEEL.indexOf(heroBy(a).type) + 8) % 8;
  if (d >= 1 && d <= 3) return "a";
  if (d >= 5) return "b";
  return roll < 0.5 ? "a" : "b";
}

/**
 * The roll for a tug over a page between two people: worked out from who they
 * are and which page, so both screens agree on the winner without asking.
 */
export function tugRoll(a: string, b: string, leaf: number): number {
  const key = `${a < b ? a : b}|${a < b ? b : a}|${leaf}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

/** Of the two heroes in a scrap, only one announces it, so it happens once. */
export function fightSender(self: string, other: string): boolean {
  return self < other;
}

export const FIGHT_MS = 1200;
export const FIGHT_COOLDOWN_MS = 5000;
/** How close counts as touching: world units over the stage, screen fractions elsewhere. */
export const REACH_WORLD = 0.08;
export const REACH_SCREEN = 0.03;
/** Closer than this, two heroes square up: an arc crackles between them and they tense. */
export const NEAR_WORLD = 0.34;

/** How squared-up two heroes this far apart are: 0 out of range, 1 touching. */
export function rivalry(distance: number): number {
  if (distance >= NEAR_WORLD) return 0;
  if (distance <= REACH_WORLD) return 1;
  const k = (NEAR_WORLD - distance) / (NEAR_WORLD - REACH_WORLD);
  return k * k;
}

/** Where a hit throws the one at `to`: straight away from `from`, `strength` long. */
export function knockback(from: { x: number; y: number }, to: { x: number; y: number }, strength: number): { x: number; y: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return { x: strength * 0.8, y: -strength * 0.6 };
  return { x: (dx / d) * strength, y: (dy / d) * strength };
}
