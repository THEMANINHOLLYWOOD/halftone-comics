// The camera. Every panel is a deliberate shot: how much the frame takes in
// (its size), where the camera stands (its angle) and what the frame is for.
// The script writer chooses them; here they are named, read back out of older
// free-worded scripts, turned into plain composing instructions for the image
// model, and used to size the panels on the page (wides get wide panels).

import type { ScriptPage, ScriptPanel } from "./types";

export const SHOT_SIZES = ["extreme wide", "wide", "medium", "close", "extreme close"] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];

export const SHOT_ANGLES = ["eye level", "low", "high", "overhead", "over the shoulder", "point of view"] as const;
export type ShotAngle = (typeof SHOT_ANGLES)[number];

const isSize = (value: unknown): value is ShotSize => SHOT_SIZES.includes(value as ShotSize);
const isAngle = (value: unknown): value is ShotAngle => SHOT_ANGLES.includes(value as ShotAngle);

// Most specific first: "extreme close-up" must not be read as "close".
const SIZE_WORDS: [RegExp, ShotSize][] = [
  [/extreme(ly)?[\s-]*close|\becu\b|\bmacro\b|\binsert\b/i, "extreme close"],
  [/extreme(ly)?[\s-]*(wide|long)|\bews\b|\bels\b|panoram|\bvista\b/i, "extreme wide"],
  [/close[\s-]*up|\bclose\b|\bcu\b|tight on|head[\s-]and[\s-]shoulders/i, "close"],
  [/\bwide\b|long shot|full[\s-](shot|figure|body)|establishing|splash|aerial/i, "wide"],
  [/\bmedium\b|\bmid[\s-]?shot\b|waist|two[\s-]shot|cowboy/i, "medium"],
];

const ANGLE_WORDS: [RegExp, ShotAngle][] = [
  [/over[\s-]the[\s-]shoulder|\bots\b/i, "over the shoulder"],
  [/point[\s-]of[\s-]view|\bpov\b/i, "point of view"],
  [/overhead|bird'?s[\s-]eye|top[\s-]down|directly above|aerial/i, "overhead"],
  [/low[\s-]angle|worm'?s[\s-]eye|from below|looking up/i, "low"],
  [/high[\s-]angle|from above|looking down/i, "high"],
  [/eye[\s-]level|straight[\s-]on/i, "eye level"],
];

/** The size and angle named in a shot written in free words, where it names them. */
export function parseShot(text: string): { size?: ShotSize; angle?: ShotAngle } {
  const size = SIZE_WORDS.find(([words]) => words.test(text))?.[1];
  const angle = ANGLE_WORDS.find(([words]) => words.test(text))?.[1];
  return { ...(size ? { size } : {}), ...(angle ? { angle } : {}) };
}

type Framed = Pick<ScriptPanel, "shot" | "size" | "angle">;

/** A panel's shot: its own fields, else what its free words say, else a medium shot at eye level. */
export function shotOf(panel: Framed): { size: ShotSize; angle: ShotAngle } {
  const read = parseShot(panel.shot ?? "");
  return {
    size: isSize(panel.size) ? panel.size : (read.size ?? "medium"),
    angle: isAngle(panel.angle) ? panel.angle : (read.angle ?? "eye level"),
  };
}

const ANGLE_LABEL: Record<ShotAngle, string> = {
  "eye level": "eye level",
  low: "low angle",
  high: "high angle",
  overhead: "overhead",
  "over the shoulder": "over the shoulder",
  "point of view": "point of view",
};

/** The shot as a script names it: "Extreme wide shot, high angle". */
export function shotLabel(size: ShotSize, angle: ShotAngle): string {
  return `${size[0].toUpperCase()}${size.slice(1)} shot, ${ANGLE_LABEL[angle]}`;
}

// How to compose each shot, for an image model that has never read a film book.
const SIZE_FRAMING: Record<ShotSize, string> = {
  "extreme wide": "the place fills the panel from edge to edge, deep and detailed, and any people are tiny in it",
  wide: "whole figures from head to foot, with the place all around them taking at least half the panel",
  medium: "figures from the waist up, some of the place behind them",
  close: "one face, head and shoulders, filling the panel",
  "extreme close": "one detail fills the whole panel (eyes, a hand, an object, a sign), nothing else in frame",
};

const ANGLE_FRAMING: Record<ShotAngle, string> = {
  "eye level": "the camera at eye level",
  low: "the camera low to the ground, looking up",
  high: "the camera high above, looking down",
  overhead: "the camera directly overhead, looking straight down",
  "over the shoulder": "the camera just behind one character's shoulder, their back in the near foreground, looking at what they face",
  "point of view": "seen through a character's own eyes, so that character is not in the panel",
};

/** Does this panel carry a chosen shot (rather than only free words from an older script)? */
export const isDirected = (panel: Framed) => panel.size !== undefined || panel.angle !== undefined;

/** One panel's camera, as the artist is told it. Older panels keep their free words. */
export function cameraLine(panel: Framed & Pick<ScriptPanel, "purpose">): string {
  if (!isDirected(panel)) return panel.shot?.trim() ? `${panel.shot.trim()}.` : "";
  const { size, angle } = shotOf(panel);
  const purpose = panel.purpose?.trim().replace(/[.\s]+$/, "");
  return `${size.toUpperCase()} SHOT: ${SIZE_FRAMING[size]}; ${ANGLE_FRAMING[angle]}.${purpose ? ` Purpose: ${purpose}.` : ""}`;
}

const isWide = (size: ShotSize) => size === "wide" || size === "extreme wide";
const isTight = (size: ShotSize) => size === "close" || size === "extreme close";

/** Does the page show its place: is one of its panels a wide or extreme wide shot? */
export function hasWide(panels: Framed[]): boolean {
  return panels.some((panel) => isWide(shotOf(panel).size));
}

function plainLayout(count: number): string {
  switch (count) {
    case 1: return "a single full-page splash panel";
    case 2: return "two stacked wide panels";
    case 3: return "three tiers, each one wide panel";
    case 4: return "a two-by-two grid, or one wide panel above three narrow ones";
    case 5: return "a wide establishing panel on top, then two rows of two";
    default: return "three tiers of two panels each";
  }
}

const listed = (numbers: number[]) =>
  numbers.length < 3 ? numbers.join(" and ") : `${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;

/**
 * How the page is laid out, following the shots: a wide or extreme wide panel
 * runs the full width of the page, the others share a tier (two to a tier, or
 * three when all are close). The widest view gets the tallest tier.
 */
export function pageLayout(panels: Framed[]): string {
  const count = panels.length;
  if (count <= 1) return "1 panel: a single full-page splash panel.";
  if (!panels.some(isDirected)) return `${count} panels, read left to right and top to bottom: ${plainLayout(count)}.`;

  const sizes = panels.map((panel) => shotOf(panel).size);
  const tiers: number[][] = [];
  let open: number[] = [];
  const close = () => {
    if (open.length) tiers.push(open);
    open = [];
  };
  sizes.forEach((size, index) => {
    if (isWide(size)) {
      close();
      tiers.push([index]);
      return;
    }
    const room = [...open, index].every((i) => isTight(sizes[i])) ? 3 : 2;
    if (open.length >= room) close();
    open.push(index);
  });
  close();

  // The hero tier: the first extreme wide, else the first wide.
  const widest = tiers.findIndex((tier) => sizes[tier[0]] === "extreme wide");
  const hero = widest >= 0 ? widest : tiers.findIndex((tier) => sizes[tier[0]] === "wide");

  const lines = tiers.map((tier, row) => {
    const numbers = tier.map((i) => i + 1);
    const tallest = row === hero && tiers.length > 1 ? ", the tallest tier on the page" : "";
    if (tier.length > 1) return `Tier ${row + 1}: panels ${listed(numbers)} side by side${tier.length === 3 ? ", three narrow panels" : ""}.`;
    return isWide(sizes[tier[0]])
      ? `Tier ${row + 1}: panel ${numbers[0]} alone, running the full width of the page${tallest}.`
      : `Tier ${row + 1}: panel ${numbers[0]} alone, a full-width strip.`;
  });
  return `${count} panels in ${tiers.length} tier${tiers.length > 1 ? "s" : ""}, read left to right and top to bottom. ${lines.join(" ")}`;
}

/**
 * Panels as the script keeps them: every chosen shot valid and labelled, and
 * never the same shot twice in a row (the second is cut to a new angle, the
 * way an editor would). Older free-worded panels are left as written.
 */
export function tidyShots<T extends ScriptPanel>(panels: T[]): T[] {
  let before: { size: ShotSize; angle: ShotAngle } | null = null;
  return panels.map((panel) => {
    if (!isDirected(panel)) {
      before = shotOf(panel);
      return panel;
    }
    const shot = shotOf(panel);
    if (before && before.size === shot.size && before.angle === shot.angle) {
      shot.angle = shot.angle === "eye level" ? "low" : "eye level";
    }
    before = shot;
    const label = shotLabel(shot.size, shot.angle);
    if (panel.size === shot.size && panel.angle === shot.angle && panel.shot === label) return panel;
    return { ...panel, size: shot.size, angle: shot.angle, shot: label };
  });
}

/** Where a script falls short of the film grammar, in plain words. Nothing to say means it holds. */
export function shotNotes(pages: Pick<ScriptPage, "panels">[]): string[] {
  const notes: string[] = [];
  const all = pages.flatMap((page) => page.panels.map(shotOf));
  if (!all.length) return notes;
  if (!isWide(all[0].size)) notes.push("The book does not open on a wide establishing shot.");
  pages.forEach((page, p) => {
    const shots = page.panels.map(shotOf);
    shots.forEach((shot, i) => {
      const prev = shots[i - 1];
      if (!prev || prev.size !== shot.size) return;
      notes.push(
        prev.angle === shot.angle
          ? `Page ${p + 1}, panels ${i} and ${i + 1} are the same shot (${shot.size}, ${shot.angle}).`
          : `Page ${p + 1}, panels ${i} and ${i + 1} are the same size (${shot.size}).`,
      );
    });
    const kinds = new Set(shots.map((s) => s.size)).size;
    if (shots.length >= 4 && kinds < 3) notes.push(`Page ${p + 1} uses only ${kinds} shot sizes across ${shots.length} panels.`);
  });
  if (!all.some((s) => isWide(s.size))) notes.push("No panel in the book is a wide or extreme wide shot.");
  if (!all.some((s) => s.size === "extreme close")) notes.push("No panel in the book is an extreme close insert.");
  return notes;
}
