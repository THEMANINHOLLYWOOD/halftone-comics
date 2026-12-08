// Where the words are on a drawn page. A page is one picture, so to let
// someone click a balloon and type in it, a model that can see is asked once
// (per drawing) where each panel and each piece of lettering sits. This file
// is the rules around that answer: what to ask for, how to read what comes
// back without trusting it, and what to do about words it did not find. No
// network and no storage here (the route under app/api does both).

import type { ScriptPanel } from "./types";

/** A rectangle on the page, in fractions of it (0 to 1), from the top-left corner. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LetterKind = "balloon" | "caption" | "sfx";
const KINDS: LetterKind[] = ["balloon", "caption", "sfx"];

/** One piece of lettering in the script: which panel (0-based), what it is, which balloon (0-based), what it says. */
export interface Wanted {
  panel: number;
  kind: LetterKind;
  index: number;
  text: string;
}

export interface Letter extends Box {
  panel: number;
  kind: LetterKind;
  index: number;
  /** Found on the drawing; false when its place is only a guess. */
  seen: boolean;
}

export interface PanelBox extends Box {
  panel: number;
  seen: boolean;
}

export interface LetterMap {
  panels: PanelBox[];
  letters: Letter[];
  /** How many pieces of lettering were found on the drawing. */
  seen: number;
}

const PAGE: Box = { x: 0, y: 0, w: 1, h: 1 };
const said = (value: string | undefined) => (value ?? "").trim();
const keyOf = (l: { panel: number; kind: LetterKind; index: number }) => `${l.panel}:${l.kind}:${l.index}`;
const contains = (outer: Box, inner: Box) =>
  inner.x >= outer.x - 1e-6 && inner.y >= outer.y - 1e-6 && inner.x + inner.w <= outer.x + outer.w + 1e-6 && inner.y + inner.h <= outer.y + outer.h + 1e-6;

/** The lettering a page's script puts on it, in reading order. A balloon's index is its place in the panel's dialogue. */
export function wanted(panels: ScriptPanel[]): Wanted[] {
  const list: Wanted[] = [];
  panels.forEach((panel, at) => {
    if (said(panel.caption)) list.push({ panel: at, kind: "caption", index: 0, text: said(panel.caption) });
    (panel.dialogue ?? []).forEach((line, index) => {
      if (said(line?.text)) list.push({ panel: at, kind: "balloon", index, text: said(line.text) });
    });
    if (said(panel.sfx)) list.push({ panel: at, kind: "sfx", index: 0, text: said(panel.sfx) });
  });
  return list;
}

// ---- guessing --------------------------------------------------------------

/** How many panels sit in each row, when nothing better is known. */
const ROWS: Record<number, number[]> = { 1: [1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 1, 2], 6: [2, 2, 2], 7: [2, 3, 2] };
const MARGIN = 0.035;
const GUTTER = 0.018;

/** A plain grid for a page of `count` panels: a stand-in until the drawing has been looked at. */
export function guessPanels(count: number): Box[] {
  const rows = ROWS[Math.min(Math.max(Math.round(count), 0), 7)];
  if (!rows) return [];
  const boxes: Box[] = [];
  const h = (1 - 2 * MARGIN - GUTTER * (rows.length - 1)) / rows.length;
  rows.forEach((across, row) => {
    const w = (1 - 2 * MARGIN - GUTTER * (across - 1)) / across;
    for (let col = 0; col < across; col += 1) boxes.push({ x: MARGIN + col * (w + GUTTER), y: MARGIN + row * (h + GUTTER), w, h });
  });
  return boxes.slice(0, count);
}

/** A likely place for a piece of lettering inside its panel: captions top-left, balloons across the top, sounds low. */
function guessLetter(panel: Box, kind: LetterKind, index: number): Box {
  const pad = 0.04;
  const inner = { x: panel.x + panel.w * pad, y: panel.y + panel.h * pad, w: panel.w * (1 - 2 * pad), h: panel.h * (1 - 2 * pad) };
  if (kind === "caption") return { x: inner.x, y: inner.y, w: inner.w * 0.46, h: inner.h * 0.14 };
  if (kind === "sfx") return { x: inner.x + inner.w * 0.3, y: inner.y + inner.h * 0.7, w: inner.w * 0.4, h: inner.h * 0.2 };
  // Balloons: three slots under the caption line, left to right, as they are read.
  const slot = Math.min(index, 2);
  const w = inner.w * 0.3;
  return { x: inner.x + slot * (inner.w * 0.35), y: inner.y + inner.h * 0.18, w, h: inner.h * 0.2 };
}

// ---- reading the model's answer --------------------------------------------

/** A box from `[ymin, xmin, ymax, xmax]` on a 0–1000 scale, clipped to the page; null when it is not one. */
function readBox(raw: unknown, least: number): Box | null {
  if (!Array.isArray(raw) || raw.length !== 4 || !raw.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const clip = (n: number) => Math.min(Math.max(n, 0), 1000);
  const [a, b, c, d] = raw as number[];
  const y0 = clip(Math.min(a, c));
  const y1 = clip(Math.max(a, c));
  const x0 = clip(Math.min(b, d));
  const x1 = clip(Math.max(b, d));
  const box = { x: x0 / 1000, y: y0 / 1000, w: (x1 - x0) / 1000, h: (y1 - y0) / 1000 };
  return box.w >= least && box.h >= least ? box : null;
}

const whole = (raw: unknown): number | null => (typeof raw === "number" && Number.isInteger(raw) ? raw : null);

/**
 * The map for a page from whatever the model answered. Nothing in the answer
 * is trusted: only panels and lettering the script really has are kept, each
 * once, and anything missing is given a guessed place so every word on the
 * page can still be clicked.
 */
export function readMap(raw: unknown, panels: ScriptPanel[]): LetterMap {
  const answer = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as { panels?: unknown; letters?: unknown };
  const guesses = guessPanels(panels.length);

  const found = new Map<number, Box>();
  for (const entry of Array.isArray(answer.panels) ? (answer.panels as { panel?: unknown; box?: unknown }[]) : []) {
    if (!entry || typeof entry !== "object") continue;
    const n = whole(entry.panel);
    const box = readBox(entry.box, 0.02);
    if (n === null || n < 1 || n > panels.length || !box || found.has(n - 1)) continue;
    found.set(n - 1, box);
  }
  const panelBoxes: PanelBox[] = panels.map((_, at) => {
    const box = found.get(at);
    return box ? { panel: at, ...box, seen: true } : { panel: at, ...(guesses[at] ?? PAGE), seen: false };
  });

  const want = new Map(wanted(panels).map((w) => [keyOf(w), w]));
  const letters = new Map<string, Letter>();
  for (const entry of Array.isArray(answer.letters) ? (answer.letters as { panel?: unknown; kind?: unknown; index?: unknown; box?: unknown }[]) : []) {
    if (!entry || typeof entry !== "object") continue;
    const n = whole(entry.panel);
    const index = whole(entry.index) ?? 1;
    const kind = KINDS.find((k) => k === entry.kind);
    const box = readBox(entry.box, 0.01);
    if (n === null || !kind || !box || box.w * box.h > 0.6) continue;
    const letter: Letter = { panel: n - 1, kind, index: kind === "balloon" ? index - 1 : 0, ...box, seen: true };
    const key = keyOf(letter);
    if (!want.has(key) || letters.has(key)) continue;
    letters.set(key, letter);
  }
  const seen = letters.size;
  for (const [key, w] of want) {
    if (!letters.has(key)) letters.set(key, { panel: w.panel, kind: w.kind, index: w.index, ...guessLetter(panelBoxes[w.panel], w.kind, w.index), seen: false });
  }
  return { panels: panelBoxes, letters: [...letters.values()], seen };
}

/**
 * The boxes to show for a draft of the page: every piece of lettering the
 * drawing has (even one emptied out, so it can be seen going) and every one
 * the draft adds, a new balloon included. A balloon taken out of the panel
 * altogether gives its box up.
 */
export function lettersFor(map: LetterMap, draft: ScriptPanel[]): Letter[] {
  const known = new Map(map.letters.map((l) => [keyOf(l), l]));
  const list: Letter[] = [];
  const place = (panel: number, kind: LetterKind, index: number, always: boolean) => {
    const key = keyOf({ panel, kind, index });
    const had = known.get(key);
    if (had) list.push(had);
    else if (always) list.push({ panel, kind, index, ...guessLetter(map.panels[panel] ?? PAGE, kind, index), seen: false });
  };
  draft.forEach((panel, at) => {
    place(at, "caption", 0, !!said(panel.caption));
    (panel.dialogue ?? []).forEach((_, index) => place(at, "balloon", index, true));
    place(at, "sfx", 0, !!said(panel.sfx));
  });
  return list;
}

/** Where one piece of lettering sits: where it was found, or a likely place in its panel when it is new. */
export function letterBox(map: LetterMap, panel: number, kind: LetterKind, index: number): Letter {
  const key = keyOf({ panel, kind, index });
  return map.letters.find((l) => keyOf(l) === key) ?? { panel, kind, index, ...guessLetter(map.panels[panel] ?? PAGE, kind, index), seen: false };
}

// ---- showing a change before it is drawn -----------------------------------

const MOST = 6;

/**
 * The box for reworded lettering: it grows about its middle with the words
 * (it never shrinks: fewer words leave room, which is fine), and it stays
 * inside the panel it belongs to.
 */
export function growBox(box: Box, was: string, now: string, within: Box): Box {
  const before = said(was).length;
  const after = said(now).length;
  if (!before || after <= before) return box;
  const limit = contains(within, box) ? within : PAGE;
  const scale = Math.sqrt(Math.min(after / before, MOST));
  const w = Math.min(box.w * scale, limit.w);
  const h = Math.min(box.h * scale, limit.h);
  const x = Math.min(Math.max(box.x + box.w / 2 - w / 2, limit.x), limit.x + limit.w - w);
  const y = Math.min(Math.max(box.y + box.h / 2 - h / 2, limit.y), limit.y + limit.h - h);
  return { x, y, w, h };
}

// How much of a box lettering really gets (a balloon is round, has an edge, and
// lines break where words do), and what one letter takes of the size squared
// (bold capitals, with their line spacing).
const FILL = 0.5;
const LETTER = 0.78;

/** A lettering size (px) at which `text` about fills a box of `width` × `height` px. */
export function fontSize(width: number, height: number, text: string): number {
  const words = said(text) || "M";
  const longest = Math.max(...words.split(/\s+/).map((word) => word.length));
  const byArea = Math.sqrt((width * height * FILL) / (words.length * LETTER));
  const byWord = width / (0.66 * longest);
  const byLine = height / 1.35;
  return Math.round(Math.min(Math.max(Math.min(byArea, byWord, byLine), 9), 44) * 10) / 10;
}

/** The least area (px²) a box needs for `text` to be read in it at `size` px. */
export function areaFor(text: string, size: number): number {
  return ((said(text).length || 1) * LETTER * size * size) / FILL;
}

/**
 * A box with room for its words at a readable size on a page shown at `page`
 * px: too small a box grows about its middle, as far as its panel lets it.
 */
export function roomyBox(box: Box, within: Box, page: { width: number; height: number }, text: string, size = 10): Box {
  const need = areaFor(text, size);
  const area = box.w * page.width * box.h * page.height;
  if (!(area > 0) || area >= need) return box;
  const limit = contains(within, box) ? within : PAGE;
  const w = Math.min(box.w * Math.sqrt(need / area), limit.w);
  const h = Math.min(need / (w * page.width) / page.height, limit.h);
  const x = Math.min(Math.max(box.x + box.w / 2 - w / 2, limit.x), limit.x + limit.w - w);
  const y = Math.min(Math.max(box.y + box.h / 2 - h / 2, limit.y), limit.y + limit.h - h);
  return { x, y, w, h: Math.max(h, Math.min(box.h, limit.h)) };
}

const INSET = 0.012;
const crosses = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where a panel's number goes: the first corner of the panel (top right, top
 * left, bottom right, bottom left, then halfway down either side) that has no
 * words under it, so the number never covers what it sits next to.
 */
export function chipSpot(panel: Box, letters: Box[], chip: { w: number; h: number }): { x: number; y: number } {
  const left = panel.x + INSET;
  const right = panel.x + panel.w - chip.w - INSET;
  const top = panel.y + INSET;
  const bottom = panel.y + panel.h - chip.h - INSET;
  const middle = panel.y + panel.h / 2 - chip.h / 2;
  const onPage = ([x, y]: number[]) => ({ x: Math.min(Math.max(x, 0), 1 - chip.w), y: Math.min(Math.max(y, 0), 1 - chip.h) });
  const spots = [[right, top], [left, top], [right, bottom], [left, bottom], [right, middle], [left, middle]].map(onPage);
  return spots.find((spot) => !letters.some((letter) => crosses({ ...spot, ...chip }, letter))) ?? spots[0];
}

// ---- asking ----------------------------------------------------------------

export const LETTERS_SYSTEM =
  "You locate things on comic pages. You answer only with boxes for what is asked, as JSON. You never describe the page and never invent lettering that is not drawn.";

/** What to ask about a page whose script has these panels. */
export function lettersPrompt(panels: ScriptPanel[]): string {
  const want = wanted(panels);
  const lines = panels.map((_, at) => {
    const mine = want.filter((w) => w.panel === at);
    if (!mine.length) return `Panel ${at + 1}: no lettering.`;
    return `Panel ${at + 1}: ${mine.map((w) => `${w.kind} ${w.kind === "balloon" ? w.index + 1 : 1} reads ${JSON.stringify(w.text)}`).join("; ")}.`;
  });
  return [
    `This image is one page of a comic. Its script has ${panels.length} panel${panels.length === 1 ? "" : "s"}, numbered in reading order (left to right, then top to bottom).`,
    "First, for every panel, give the box around the whole panel.",
    "Then find each piece of lettering listed below and give the box around all of it: the whole speech balloon, the whole caption box, or all of the sound-effect lettering (not just the letters inside).",
    ...lines,
    'Kinds are "balloon" (speech or thought), "caption" (a narration box) and "sfx" (a sound effect). Use the panel number and the lettering\'s own number exactly as listed.',
    "Boxes are [ymin, xmin, ymax, xmax], each a whole number from 0 to 1000, measured from the page's top-left corner.",
    "The words drawn may differ a little from the script: match by meaning and by where it sits. Leave out anything you cannot find instead of guessing.",
  ].join("\n");
}

const BOX = { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4 };

export const LETTERS_SCHEMA = {
  type: "object",
  properties: {
    panels: {
      type: "array",
      items: { type: "object", properties: { panel: { type: "integer" }, box: BOX }, required: ["panel", "box"] },
    },
    letters: {
      type: "array",
      items: {
        type: "object",
        properties: { panel: { type: "integer" }, kind: { type: "string", enum: [...KINDS] }, index: { type: "integer" }, box: BOX },
        required: ["panel", "kind", "index", "box"],
      },
    },
  },
  required: ["panels", "letters"],
};
