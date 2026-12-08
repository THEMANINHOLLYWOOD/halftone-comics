// The board: a whole comic as cards joined by wires. The story feeds a brief
// for every sheet; a story page's brief feeds its panels; the words feed the
// sheet that is drawn from them. Everything here is arithmetic and lists:
// which cards and wires there are, where they stand, how a wire curves, how
// the view pans and zooms, and which sheets have changes waiting. The drawing
// and the pointer work are in components/board.

import { EMPTY, wordsChanged, writtenFor, type Draft } from "./drafts";
import { pageNumber } from "./pages";
import type { Comic, ComicPage, ComicScript, ScriptPanel } from "./types";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

export interface Rect extends Point, Size {}

/** Where the board sits on the screen: a point on the board, times `k`, plus (x, y), is a point on the screen. */
export interface View {
  x: number;
  y: number;
  k: number;
}

export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// ---- the graph -----------------------------------------------------------------

export type BoardNodeKind = "story" | "brief" | "panel" | "sheet";

export interface BoardNode {
  /** "story", "brief:<page id>", "panel:<page id>:<index>", "sheet:<page id>". */
  id: string;
  kind: BoardNodeKind;
  /** The sheet this card belongs to ("" for the story, which belongs to them all). */
  pageId: string;
  /** Panels: which panel of its page, from 0. Everything else: -1. */
  index: number;
  /** How many wires arrive at it, and how many leave. */
  inputs: number;
  outputs: number;
}

export interface BoardWire {
  /** "<from>><to>". */
  id: string;
  from: string;
  to: string;
}

export interface BoardGraph {
  nodes: BoardNode[];
  wires: BoardWire[];
}

export const STORY = "story";
export const briefId = (pageId: string) => `brief:${pageId}`;
export const panelId = (pageId: string, index: number) => `panel:${pageId}:${index}`;
export const sheetId = (pageId: string) => `sheet:${pageId}`;

/** One sheet's draft out of all the drafts on this device (kept under the same key as `draftKey` in lib/editing.ts). */
export function sheetDraft(drafts: Record<string, Draft>, comicId: string, pageId: string): Draft {
  return drafts[`${comicId}:${pageId}`] ?? EMPTY;
}

/** What a sheet is called on its cards: "Cover", "Page 2", "Back". */
export function sheetName(pages: ComicPage[], page: ComicPage): string {
  if (page.kind === "cover") return "Cover";
  if (page.kind === "back") return "Back";
  return `Page ${pageNumber(pages, page.id)}`;
}

/** A story page's panels as the board shows them: the draft's when there is one, else the script's. */
export function shownPanels(comic: Comic, script: ComicScript | null, drafts: Record<string, Draft>, page: ComicPage): ScriptPanel[] {
  if (page.kind !== "page") return [];
  const written = writtenFor(script, comic.pages, page).panels;
  // Without the page's words there is nothing to start a draft from.
  if (!written) return [];
  return sheetDraft(drafts, comic.id, page.id).panels ?? written;
}

/**
 * The cards and wires of a comic, in reading order: the story, then for each
 * sheet its brief, its panels (story pages only) and the sheet. Ids are made
 * from page ids, so a card keeps its name when other pages come and go.
 */
export function boardGraph(comic: Comic, script: ComicScript | null, drafts: Record<string, Draft> = {}): BoardGraph {
  const nodes: BoardNode[] = [{ id: STORY, kind: "story", pageId: "", index: -1, inputs: 0, outputs: 0 }];
  const wires: BoardWire[] = [];
  const wire = (from: string, to: string) => wires.push({ id: `${from}>${to}`, from, to });
  for (const page of comic.pages) {
    const brief = briefId(page.id);
    const sheet = sheetId(page.id);
    nodes.push({ id: brief, kind: "brief", pageId: page.id, index: -1, inputs: 0, outputs: 0 });
    wire(STORY, brief);
    const panels = shownPanels(comic, script, drafts, page);
    panels.forEach((_, index) => {
      const id = panelId(page.id, index);
      nodes.push({ id, kind: "panel", pageId: page.id, index, inputs: 0, outputs: 0 });
      wire(brief, id);
      wire(id, sheet);
    });
    // A cover's picture comes straight from its brief; so does a page whose words are not here (yet).
    if (!panels.length) wire(brief, sheet);
    nodes.push({ id: sheet, kind: "sheet", pageId: page.id, index: -1, inputs: 0, outputs: 0 });
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const { from, to } of wires) {
    byId.get(from)!.outputs += 1;
    byId.get(to)!.inputs += 1;
  }
  return { nodes, wires };
}

// ---- what changed --------------------------------------------------------------

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The cards whose draft differs from the comic as written. A sheet is among
 * them when it would be drawn differently: its words changed, or there is a
 * note about the drawing.
 */
export function changedNodes(comic: Comic, script: ComicScript | null, drafts: Record<string, Draft>): Set<string> {
  const changed = new Set<string>();
  for (const page of comic.pages) {
    const draft = sheetDraft(drafts, comic.id, page.id);
    if (draft === EMPTY) continue;
    const written = writtenFor(script, comic.pages, page);
    const words = wordsChanged(page.kind, draft, written);
    if (words && page.kind === "page" && draft.panels && written.panels) {
      const was = written.panels;
      draft.panels.forEach((panel, index) => {
        if (index >= was.length || !same(panel, was[index])) changed.add(panelId(page.id, index));
      });
      // Panels added or taken away: the page itself is laid out again.
      if (draft.panels.length !== was.length) changed.add(briefId(page.id));
    } else if (words) {
      changed.add(briefId(page.id));
    }
    if (words || draft.note.trim()) changed.add(sheetId(page.id));
  }
  return changed;
}

/** The sheets (page ids, in the book's order) that have changes waiting to be drawn. */
export function changedSheets(comic: Comic, script: ComicScript | null, drafts: Record<string, Draft>): string[] {
  const changed = changedNodes(comic, script, drafts);
  return comic.pages.filter((page) => changed.has(sheetId(page.id))).map((page) => page.id);
}

/** The wires that carry a change: the ones leaving a changed card. */
export function liveWires(graph: BoardGraph, changed: Set<string>): string[] {
  return graph.wires.filter((wire) => changed.has(wire.from)).map((wire) => wire.id);
}

/** The first panel that does not say what is drawn (the server would drop it without a word), or -1. */
export function blankPanel(panels: ScriptPanel[] | undefined): number {
  return panels ? panels.findIndex((panel) => !panel.action?.trim()) : -1;
}

// ---- layout --------------------------------------------------------------------

/** How big a card is taken to be until it has been measured. */
export const DEFAULT_SIZE: Record<BoardNodeKind, Size> = {
  story: { w: 280, h: 300 },
  brief: { w: 280, h: 160 },
  panel: { w: 360, h: 200 },
  sheet: { w: 264, h: 560 },
};

/** Between columns: room for the wires to curve. */
export const COLUMN_GAP = 112;
/** Between a page's panels. */
export const ROW_GAP = 20;
/** Between one sheet's row and the next. */
export const BAND_GAP = 72;

const COLUMN: Record<BoardNodeKind, number> = { story: 0, brief: 1, panel: 2, sheet: 3 };

/**
 * Where every card stands. Four columns (story, briefs, panels, sheets), each
 * as wide as its widest card; one row per sheet, as tall as the tallest thing
 * in it. A page's panels stack from the top of its row, so a panel that grows
 * while it is typed in never moves itself, only what is below; the brief and
 * the sheet sit level with the middle of the row.
 */
export function layoutBoard(graph: BoardGraph, sizes: Record<string, Size> = {}): Record<string, Point> {
  const size = (node: BoardNode) => sizes[node.id] ?? DEFAULT_SIZE[node.kind];
  const widths = [0, 0, 0, 0];
  for (const node of graph.nodes) widths[COLUMN[node.kind]] = Math.max(widths[COLUMN[node.kind]], size(node).w);
  // A column with nothing in it (no panels at all) takes no room.
  const lefts: number[] = [];
  let left = 0;
  for (const width of widths) {
    lefts.push(left);
    if (width > 0) left += width + COLUMN_GAP;
  }

  const rows = new Map<string, BoardNode[]>();
  for (const node of graph.nodes) {
    if (node.kind === "story") continue;
    rows.set(node.pageId, [...(rows.get(node.pageId) ?? []), node]);
  }
  const heights = [...rows.values()].map((row) => {
    const panels = row.filter((node) => node.kind === "panel");
    const stack = panels.reduce((sum, node) => sum + size(node).h, 0) + ROW_GAP * Math.max(panels.length - 1, 0);
    return Math.max(stack, ...row.filter((node) => node.kind !== "panel").map((node) => size(node).h));
  });
  const total = heights.reduce((sum, h) => sum + h, 0) + BAND_GAP * Math.max(heights.length - 1, 0);

  const at: Record<string, Point> = {};
  const story = graph.nodes.find((node) => node.kind === "story");
  const storyH = story ? size(story).h : 0;
  if (story) at[story.id] = { x: lefts[0], y: Math.max(0, Math.round((total - storyH) / 2)) };

  // A story taller than the whole book: the book stands beside its middle instead.
  let top = Math.max(0, Math.round((storyH - total) / 2));
  [...rows.values()].forEach((row, i) => {
    let next = top;
    for (const node of row) {
      const x = lefts[COLUMN[node.kind]];
      if (node.kind === "panel") {
        at[node.id] = { x, y: next };
        next += size(node).h + ROW_GAP;
      } else {
        at[node.id] = { x, y: top + Math.round((heights[i] - size(node).h) / 2) };
      }
    }
    top += heights[i] + BAND_GAP;
  });
  return at;
}

/** Every card's place and size together. */
export function rectsOf(graph: BoardGraph, at: Record<string, Point>, sizes: Record<string, Size>): Record<string, Rect> {
  const rects: Record<string, Rect> = {};
  for (const node of graph.nodes) {
    const point = at[node.id];
    if (point) rects[node.id] = { ...point, ...(sizes[node.id] ?? DEFAULT_SIZE[node.kind]) };
  }
  return rects;
}

/** The smallest box around some cards, or null when there are none. */
export function boundsOf(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
}

// ---- wires ---------------------------------------------------------------------

/** The height of the label above a card. Handles sit at the middle of the card under it. */
export const LABEL_H = 26;

/** Where wires meet a card: in at the middle of its left edge, out at the middle of its right. */
export function ports(rect: Rect): { in: Point; out: Point } {
  const y = rect.y + LABEL_H + (rect.h - LABEL_H) / 2;
  return { in: { x: rect.x, y }, out: { x: rect.x + rect.w, y } };
}

/** The least a wire bows out sideways, so short and backward wires still read as wires. */
const BOW = 60;
const round = (n: number) => Math.round(n * 10) / 10 + 0;

/** A wire as an SVG path: one cubic curve that leaves and arrives level. */
export function wirePath(from: Point, to: Point): string {
  const bow = Math.max(BOW, Math.abs(to.x - from.x) / 2);
  return `M ${round(from.x)} ${round(from.y)} C ${round(from.x + bow)} ${round(from.y)}, ${round(to.x - bow)} ${round(to.y)}, ${round(to.x)} ${round(to.y)}`;
}

// ---- the view ------------------------------------------------------------------

/** As far out and in as a wheel, a pinch or the buttons go. */
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 1.6;
/** Fitting a very large board may go below the least zoom rather than hide part of it. */
const FIT_FLOOR = 0.02;

const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/**
 * Zoom by `factor`, keeping the board point under `point` (on the screen)
 * where it is. A view that Fit made smaller than the least zoom stays as it
 * is when zoomed out, rather than jumping in.
 */
export function zoomAt(view: View, point: Point, factor: number): View {
  const k = clamp(view.k * factor, Math.min(MIN_ZOOM, view.k), MAX_ZOOM);
  if (k === view.k) return view;
  const scale = k / view.k;
  return { x: point.x - (point.x - view.x) * scale, y: point.y - (point.y - view.y) * scale, k };
}

/**
 * The view that shows all of `bounds`, centred in what the screen has left
 * after `inset` (room kept clear for the bars). Never past full size.
 */
export function fitView(bounds: Rect, screen: Size, options: { inset?: number | Inset; min?: number; max?: number } = {}): View {
  const inset = typeof options.inset === "number" ? { top: options.inset, right: options.inset, bottom: options.inset, left: options.inset } : (options.inset ?? { top: 0, right: 0, bottom: 0, left: 0 });
  const room = { w: Math.max(screen.w - inset.left - inset.right, 0), h: Math.max(screen.h - inset.top - inset.bottom, 0) };
  const wanted = Math.min(bounds.w > 0 ? room.w / bounds.w : Infinity, bounds.h > 0 ? room.h / bounds.h : Infinity);
  const k = clamp(wanted, Math.max(options.min ?? FIT_FLOOR, 0.001), options.max ?? 1);
  return {
    x: inset.left + (room.w - bounds.w * k) / 2 - bounds.x * k,
    y: inset.top + (room.h - bounds.h * k) / 2 - bounds.y * k,
    k,
  };
}

/** Below this zoom the words on a card can no longer be read. */
export const LEGIBLE = 0.5;

/**
 * The view a board opens on. `wanted` runs from the most to the least: the
 * whole board, then the row of the sheet you came from, then that sheet
 * alone. It shows the most that can still be read; when not even the last
 * can, the last anyway, as large as fits.
 */
export function openingView(wanted: Rect[], screen: Size, inset: number | Inset = 0): View {
  let view: View = { x: 0, y: 0, k: 1 };
  for (const [i, rect] of wanted.entries()) {
    view = fitView(rect, screen, { inset, min: i === wanted.length - 1 ? MIN_ZOOM : undefined });
    if (view.k >= LEGIBLE) break;
  }
  return view;
}

/** The part of the board that is on the screen. */
export function visibleRect(view: View, screen: Size): Rect {
  return { x: (0 - view.x) / view.k, y: (0 - view.y) / view.k, w: screen.w / view.k, h: screen.h / view.k };
}

/** The same zoom, with this board point in the middle of the screen. */
export function centreOn(view: View, point: Point, screen: Size): View {
  return { x: screen.w / 2 - point.x * view.k, y: screen.h / 2 - point.y * view.k, k: view.k };
}

/**
 * Pan just far enough that `rect` (on the board) is on the screen with
 * `margin` to spare. Returns the same view when it already is. Something
 * larger than the screen shows its top left corner.
 */
export function revealRect(view: View, rect: Rect, screen: Size, margin = 0): View {
  const shift = (start: number, length: number, room: number) => {
    if (start < margin) return margin - start;
    const over = start + length - (room - margin);
    return over > 0 ? -Math.min(over, start - margin) : 0;
  };
  const dx = shift(rect.x * view.k + view.x, rect.w * view.k, screen.w);
  const dy = shift(rect.y * view.k + view.y, rect.h * view.k, screen.h);
  return dx || dy ? { x: view.x + dx, y: view.y + dy, k: view.k } : view;
}

const GRID = 24;

/** How far apart the dots of the grid are, in board units: doubled as the board gets small, so they never crowd. */
export function gridStep(k: number): number {
  let step = GRID;
  while (step * k < 14 && step < GRID * 1024) step *= 2;
  return step;
}

/** How much one wheel event (with ctrl or cmd, or a trackpad pinch) zooms: a little, however hard the wheel is spun. */
export function wheelFactor(deltaY: number): number {
  return Math.exp(-clamp(deltaY, -30, 30) * 0.01);
}
