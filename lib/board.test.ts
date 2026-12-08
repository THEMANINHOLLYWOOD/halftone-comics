import { expect, test } from "vitest";
import {
  BAND_GAP,
  blankPanel,
  boardGraph,
  boundsOf,
  centreOn,
  changedNodes,
  changedSheets,
  COLUMN_GAP,
  DEFAULT_SIZE,
  fitView,
  gridStep,
  LABEL_H,
  layoutBoard,
  LEGIBLE,
  liveWires,
  MAX_ZOOM,
  MIN_ZOOM,
  openingView,
  ports,
  rectsOf,
  revealRect,
  ROW_GAP,
  sheetDraft,
  sheetName,
  visibleRect,
  wheelFactor,
  wirePath,
  zoomAt,
  type BoardGraph,
  type Rect,
  type Size,
} from "./board";
import { EMPTY, type Draft } from "./drafts";
import { draftKey } from "./editing";
import type { Comic, ComicPage, ComicScript, ScriptPanel } from "./types";

const sheet = (id: string, kind: ComicPage["kind"] = "page"): ComicPage => ({ id, kind, status: "ready", rev: 1 });
const book = (...ids: string[]): ComicPage[] => [sheet("cover", "cover"), ...ids.map((id) => sheet(id)), sheet("back", "back")];
const comicOf = (pages: ComicPage[], id = "c1"): Comic => ({
  id,
  title: "BLACKOUT",
  era: "newsstand",
  collection: "new",
  createdAt: "2026-12-08T00:00:00.000Z",
  status: "ready",
  pages,
});

const panel = (action: string, more: Partial<ScriptPanel> = {}): ScriptPanel => ({ shot: "Medium shot", action, dialogue: [], ...more });
const script: ComicScript = {
  title: "BLACKOUT",
  tagline: "",
  logline: "Two friends keep the party alive.",
  setting: "One Loudoun, at night.",
  characters: [
    { name: "Ana", look: "" },
    { name: "Dylan", look: "" },
  ],
  cover: { concept: "Two friends under a neon sign.", blurb: "ELECTRIC NIGHT!" },
  pages: [
    { summary: "They step outside.", panels: [panel("A street at night."), panel("They step out.", { dialogue: [{ speaker: "Ana", text: "Wild night." }] })] },
    { summary: "The lights go out.", panels: [panel("Sparks fly."), panel("Darkness.", { caption: "Blackout!" }), panel("A transformer blows.", { sfx: "BOOM" })] },
  ],
  back: { concept: "The street, quiet again." },
};
const comic = comicOf(book("page-01", "page-02"));
const ids = (graph: BoardGraph) => graph.nodes.map((n) => n.id);
const wires = (graph: BoardGraph) => graph.wires.map((w) => w.id);
const drafts = (pageId: string, draft: Partial<Draft>, comicId = "c1"): Record<string, Draft> => ({ [draftKey(comicId, pageId)]: { ...EMPTY, ...draft } });

// ---- the graph ---------------------------------------------------------------

test("the board has the story, then for each sheet its brief, its panels and the sheet itself", () => {
  const graph = boardGraph(comic, script);
  expect(ids(graph)).toEqual([
    "story",
    "brief:cover",
    "sheet:cover",
    "brief:page-01",
    "panel:page-01:0",
    "panel:page-01:1",
    "sheet:page-01",
    "brief:page-02",
    "panel:page-02:0",
    "panel:page-02:1",
    "panel:page-02:2",
    "sheet:page-02",
    "brief:back",
    "sheet:back",
  ]);
  expect(graph.nodes.find((n) => n.id === "panel:page-02:1")).toMatchObject({ kind: "panel", pageId: "page-02", index: 1 });
  expect(graph.nodes.find((n) => n.id === "story")).toMatchObject({ kind: "story", pageId: "" });
});

test("wires run from the story to every brief, from a page's brief through its panels to its sheet, and from a cover's brief straight to it", () => {
  const graph = boardGraph(comic, script);
  expect(wires(graph)).toEqual([
    "story>brief:cover",
    "brief:cover>sheet:cover",
    "story>brief:page-01",
    "brief:page-01>panel:page-01:0",
    "panel:page-01:0>sheet:page-01",
    "brief:page-01>panel:page-01:1",
    "panel:page-01:1>sheet:page-01",
    "story>brief:page-02",
    "brief:page-02>panel:page-02:0",
    "panel:page-02:0>sheet:page-02",
    "brief:page-02>panel:page-02:1",
    "panel:page-02:1>sheet:page-02",
    "brief:page-02>panel:page-02:2",
    "panel:page-02:2>sheet:page-02",
    "story>brief:back",
    "brief:back>sheet:back",
  ]);
});

test("each card knows how many wires arrive and leave", () => {
  const graph = boardGraph(comic, script);
  const node = (id: string) => graph.nodes.find((n) => n.id === id)!;
  expect(node("story")).toMatchObject({ inputs: 0, outputs: 4 });
  expect(node("brief:page-02")).toMatchObject({ inputs: 1, outputs: 3 });
  expect(node("panel:page-02:0")).toMatchObject({ inputs: 1, outputs: 1 });
  expect(node("sheet:page-02")).toMatchObject({ inputs: 3, outputs: 0 });
  expect(node("sheet:cover")).toMatchObject({ inputs: 1, outputs: 0 });
});

test("cards are named after the page's id, so they keep their names when another page is removed", () => {
  const fewer = comicOf(book("page-02"));
  const graph = boardGraph(fewer, { ...script, pages: [script.pages[1]] });
  expect(ids(graph)).toContain("panel:page-02:2");
  expect(ids(graph)).not.toContain("brief:page-01");
});

test("without the comic's words there are no panels, and each brief goes straight to its sheet", () => {
  const graph = boardGraph(comic, null);
  expect(ids(graph)).toEqual(["story", "brief:cover", "sheet:cover", "brief:page-01", "sheet:page-01", "brief:page-02", "sheet:page-02", "brief:back", "sheet:back"]);
  expect(wires(graph)).toContain("brief:page-01>sheet:page-01");
});

test("a page the script has not caught up with yet (just added) still has its brief and sheet", () => {
  const longer = comicOf(book("page-01", "page-02", "page-03"));
  const graph = boardGraph(longer, script);
  expect(ids(graph)).toContain("brief:page-03");
  expect(wires(graph)).toContain("brief:page-03>sheet:page-03");
  expect(ids(graph).some((id) => id.startsWith("panel:page-03"))).toBe(false);
});

test("panels being added or taken away in a draft show on the board before they are sent", () => {
  const more = boardGraph(comic, script, drafts("page-01", { panels: [...script.pages[0].panels, panel("")] }));
  expect(ids(more)).toContain("panel:page-01:2");
  expect(more.nodes.find((n) => n.id === "sheet:page-01")?.inputs).toBe(3);
  const fewer = boardGraph(comic, script, drafts("page-02", { panels: [script.pages[1].panels[0]] }));
  expect(ids(fewer).filter((id) => id.startsWith("panel:page-02"))).toEqual(["panel:page-02:0"]);
  // Somebody else's comic has its own drafts.
  const other = boardGraph(comic, script, drafts("page-01", { panels: [panel("x")] }, "c2"));
  expect(ids(other)).toEqual(ids(boardGraph(comic, script)));
});

test("a sheet's draft is found under the same key the editor keeps it", () => {
  const all = drafts("page-02", { note: "Make it night." });
  expect(sheetDraft(all, "c1", "page-02").note).toBe("Make it night.");
  expect(sheetDraft(all, "c1", "page-01")).toBe(EMPTY);
  expect(sheetDraft(all, "c2", "page-02")).toBe(EMPTY);
});

test("sheets are called by what they are and where they fall in the book", () => {
  const pages = book("page-01", "page-04");
  expect(sheetName(pages, pages[0])).toBe("Cover");
  expect(sheetName(pages, pages[1])).toBe("Page 1");
  expect(sheetName(pages, pages[2])).toBe("Page 2");
  expect(sheetName(pages, pages[3])).toBe("Back");
});

// ---- what changed --------------------------------------------------------------

test("nothing typed, nothing changed", () => {
  expect(changedSheets(comic, script, {})).toEqual([]);
  expect([...changedNodes(comic, script, {})]).toEqual([]);
});

test("a reworded balloon marks its panel and its sheet, and no other panel", () => {
  const panels = script.pages[0].panels.map((p, i) => (i === 1 ? { ...p, dialogue: [{ speaker: "Ana", text: "What a night." }] } : p));
  const all = drafts("page-01", { panels });
  expect(changedSheets(comic, script, all)).toEqual(["page-01"]);
  expect([...changedNodes(comic, script, all)].sort()).toEqual(["panel:page-01:1", "sheet:page-01"]);
});

test("words typed and then put back are not a change", () => {
  const all = drafts("page-01", { panels: script.pages[0].panels.map((p) => ({ ...p })) });
  expect(changedSheets(comic, script, all)).toEqual([]);
  expect(changedNodes(comic, script, all).size).toBe(0);
});

test("a note about the drawing marks the sheet alone; a note of only spaces is nothing", () => {
  const all = drafts("page-02", { note: "Make it night." });
  expect(changedSheets(comic, script, all)).toEqual(["page-02"]);
  expect([...changedNodes(comic, script, all)]).toEqual(["sheet:page-02"]);
  expect(changedSheets(comic, script, drafts("page-02", { note: "   " }))).toEqual([]);
});

test("a panel added or taken away marks the page's brief too: the whole page is laid out again", () => {
  const added = drafts("page-01", { panels: [...script.pages[0].panels, panel("A new moment.")] });
  expect([...changedNodes(comic, script, added)].sort()).toEqual(["brief:page-01", "panel:page-01:2", "sheet:page-01"]);
  const removed = drafts("page-02", { panels: script.pages[1].panels.slice(0, 2) });
  expect([...changedNodes(comic, script, removed)].sort()).toEqual(["brief:page-02", "sheet:page-02"]);
});

test("the cover's and the back's words mark their briefs and sheets", () => {
  const cover = drafts("cover", { cover: { title: "BLACKOUT II", blurb: "ELECTRIC NIGHT!", concept: "Two friends under a neon sign." } });
  expect([...changedNodes(comic, script, cover)].sort()).toEqual(["brief:cover", "sheet:cover"]);
  const back = drafts("back", { back: "The street at dawn." });
  expect([...changedNodes(comic, script, back)].sort()).toEqual(["brief:back", "sheet:back"]);
  expect(changedSheets(comic, script, { ...cover, ...back })).toEqual(["cover", "back"]);
});

test("changed sheets come in the book's order, and only this comic's drafts count", () => {
  const all = { ...drafts("back", { note: "Dawn." }), ...drafts("page-02", { note: "Night." }), ...drafts("cover", { note: "Brighter." }), ...drafts("page-01", { note: "Other comic." }, "c2") };
  expect(changedSheets(comic, script, all)).toEqual(["cover", "page-02", "back"]);
});

test("the wires leaving a changed card are the ones that will be redrawn", () => {
  const graph = boardGraph(comic, script);
  const live = liveWires(graph, new Set(["panel:page-01:1", "sheet:page-01"]));
  expect(live).toEqual(["panel:page-01:1>sheet:page-01"]);
  expect(liveWires(graph, new Set(["brief:cover"]))).toEqual(["brief:cover>sheet:cover"]);
  // Panels added or taken away: every wire from the page's brief.
  expect(liveWires(graph, new Set(["brief:page-01"]))).toEqual(["brief:page-01>panel:page-01:0", "brief:page-01>panel:page-01:1"]);
  expect(liveWires(graph, new Set())).toEqual([]);
});

test("a panel that does not say what is drawn is found before the page is sent", () => {
  expect(blankPanel([panel("A street."), panel("  "), panel("")])).toBe(1);
  expect(blankPanel([panel("A street.")])).toBe(-1);
  expect(blankPanel(undefined)).toBe(-1);
});

// ---- layout --------------------------------------------------------------------

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function expectNoOverlap(graph: BoardGraph, sizes: Record<string, Size>) {
  const rects = rectsOf(graph, layoutBoard(graph, sizes), sizes);
  const list = Object.entries(rects);
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      expect(overlap(list[i][1], list[j][1]), `${list[i][0]} over ${list[j][0]}`).toBe(false);
    }
  }
}

test("the four kinds of card stand in four columns, left to right, with room between them for the wires", () => {
  const graph = boardGraph(comic, script);
  const at = layoutBoard(graph, {});
  const column = (kind: string) => [...new Set(graph.nodes.filter((n) => n.kind === kind).map((n) => at[n.id].x))];
  expect(column("story")).toEqual([0]);
  expect(column("brief")).toEqual([DEFAULT_SIZE.story.w + COLUMN_GAP]);
  expect(column("panel")).toEqual([DEFAULT_SIZE.story.w + COLUMN_GAP + DEFAULT_SIZE.brief.w + COLUMN_GAP]);
  expect(column("sheet")).toEqual([DEFAULT_SIZE.story.w + DEFAULT_SIZE.brief.w + DEFAULT_SIZE.panel.w + COLUMN_GAP * 3]);
});

test("a column is as wide as its widest card", () => {
  const graph = boardGraph(comic, script);
  const at = layoutBoard(graph, { "brief:page-01": { w: 500, h: 100 } });
  expect(at["panel:page-01:0"].x).toBe(DEFAULT_SIZE.story.w + COLUMN_GAP + 500 + COLUMN_GAP);
});

test("with no panels at all, the sheets move up beside the briefs instead of leaving a hole", () => {
  const graph = boardGraph(comic, null);
  const at = layoutBoard(graph, {});
  expect(at["sheet:cover"].x).toBe(DEFAULT_SIZE.story.w + COLUMN_GAP + DEFAULT_SIZE.brief.w + COLUMN_GAP);
});

test("no card overlaps another, whatever their sizes", () => {
  const graph = boardGraph(comic, script);
  expectNoOverlap(graph, {});
  // Panels grown long with typing, a tall brief, a short sheet.
  const sizes: Record<string, Size> = {
    story: { w: 280, h: 900 },
    "brief:cover": { w: 280, h: 700 },
    "sheet:cover": { w: 264, h: 120 },
    "panel:page-01:0": { w: 320, h: 610 },
    "panel:page-01:1": { w: 320, h: 45 },
    "brief:page-02": { w: 280, h: 2000 },
    "panel:page-02:1": { w: 320, h: 333 },
    "sheet:back": { w: 264, h: 1500 },
  };
  expectNoOverlap(graph, sizes);
});

test("a page's panels stack in order with a gap, and each sheet's row comes below the last", () => {
  const graph = boardGraph(comic, script);
  const sizes: Record<string, Size> = { "panel:page-02:0": { w: 320, h: 300 }, "panel:page-02:1": { w: 320, h: 150 } };
  const rects = rectsOf(graph, layoutBoard(graph, sizes), sizes);
  expect(rects["panel:page-02:1"].y).toBe(rects["panel:page-02:0"].y + 300 + ROW_GAP);
  expect(rects["panel:page-02:2"].y).toBe(rects["panel:page-02:1"].y + 150 + ROW_GAP);
  const bottom = (id: string) => rects[id].y + rects[id].h;
  const rowBottom = Math.max(bottom("brief:cover"), bottom("sheet:cover"));
  const nextTop = Math.min(rects["brief:page-01"].y, rects["panel:page-01:0"].y, rects["sheet:page-01"].y);
  expect(nextTop).toBe(rowBottom + BAND_GAP);
});

test("a brief and its sheet sit level with the middle of their panels", () => {
  const graph = boardGraph(comic, script);
  const rects = rectsOf(graph, layoutBoard(graph, {}), {});
  const middle = (id: string) => rects[id].y + rects[id].h / 2;
  const first = rects["panel:page-02:0"];
  const last = rects["panel:page-02:2"];
  const panelsMiddle = (first.y + last.y + last.h) / 2;
  expect(Math.abs(middle("brief:page-02") - panelsMiddle)).toBeLessThanOrEqual(1);
  expect(Math.abs(middle("sheet:page-02") - panelsMiddle)).toBeLessThanOrEqual(1);
});

test("a card that grows pushes what is below it down, and never moves itself or what is above", () => {
  const graph = boardGraph(comic, script);
  const before = layoutBoard(graph, {});
  const taller = { w: DEFAULT_SIZE.panel.w, h: DEFAULT_SIZE.panel.h + 80 };
  // Three panels stand taller than their sheet: the whole row grows with them.
  const after = layoutBoard(graph, { "panel:page-02:0": taller });
  expect(after["panel:page-02:0"]).toEqual(before["panel:page-02:0"]);
  expect(after["panel:page-01:1"]).toEqual(before["panel:page-01:1"]);
  expect(after["panel:page-02:1"].y).toBe(before["panel:page-02:1"].y + 80);
  expect(after["sheet:back"].y).toBe(before["sheet:back"].y + 80);
  // Two panels are shorter than their sheet: typing in one moves only the panel under it.
  const short = layoutBoard(graph, { "panel:page-01:0": taller });
  expect(short["panel:page-01:0"]).toEqual(before["panel:page-01:0"]);
  expect(short["panel:page-01:1"].y).toBe(before["panel:page-01:1"].y + 80);
  expect(short["sheet:page-01"]).toEqual(before["sheet:page-01"]);
  expect(short["brief:page-02"]).toEqual(before["brief:page-02"]);
});

test("a story taller than the whole book stands at the top, with the book beside its middle", () => {
  const single = comicOf([sheet("cover", "cover")]);
  const graph = boardGraph(single, null);
  const sizes = { story: { w: 280, h: 1000 }, "sheet:cover": { w: 264, h: 400 }, "brief:cover": { w: 280, h: 100 } };
  const at = layoutBoard(graph, sizes);
  expect(at.story.y).toBe(0);
  expect(at["sheet:cover"].y).toBe(300);
  expect(at["brief:cover"].y).toBe(450);
});

test("the story stands beside the middle of the whole book", () => {
  const graph = boardGraph(comic, script);
  const rects = rectsOf(graph, layoutBoard(graph, {}), {});
  const all = boundsOf(Object.values(rects))!;
  expect(Math.abs(rects.story.y + rects.story.h / 2 - (all.y + all.h / 2))).toBeLessThanOrEqual(1);
  expect(all.y).toBe(0);
});

test("the bounds of some cards hold all of them; no cards, no bounds", () => {
  expect(boundsOf([{ x: 10, y: 20, w: 100, h: 50 }, { x: -40, y: 60, w: 20, h: 200 }])).toEqual({ x: -40, y: 20, w: 150, h: 240 });
  expect(boundsOf([])).toBeNull();
});

// ---- wires ---------------------------------------------------------------------

test("a wire leaves the middle of a card's right edge and arrives at the middle of the next one's left, under the label", () => {
  const p = ports({ x: 100, y: 50, w: 280, h: LABEL_H + 200 });
  expect(p.in).toEqual({ x: 100, y: 50 + LABEL_H + 100 });
  expect(p.out).toEqual({ x: 380, y: 50 + LABEL_H + 100 });
});

test("a wire is one smooth curve that leaves and arrives level", () => {
  expect(wirePath({ x: 0, y: 0 }, { x: 200, y: 100 })).toBe("M 0 0 C 100 0, 100 100, 200 100");
  // The control points share their end's height, so the curve is level where it meets a handle.
  const [, c1y, , c2y] = wirePath({ x: 10, y: 40 }, { x: 310, y: -80 }).match(/C (\S+) (\S+), (\S+) (\S+),/)!.slice(1).map(Number);
  expect(c1y).toBe(40);
  expect(c2y).toBe(-80);
});

test("a wire between cards that are close, or the wrong way round, still bows out enough to be seen", () => {
  expect(wirePath({ x: 0, y: 0 }, { x: 20, y: 100 })).toBe("M 0 0 C 60 0, -40 100, 20 100");
  expect(wirePath({ x: 300, y: 0 }, { x: 0, y: 50 })).toBe("M 300 0 C 450 0, -150 50, 0 50");
});

test("wire numbers are rounded, so a path does not change by a hair's breadth", () => {
  expect(wirePath({ x: 0.04, y: 10.26 }, { x: 200.02, y: 99.96 })).toBe("M 0 10.3 C 100 10.3, 100 100, 200 100");
});

// ---- the view ------------------------------------------------------------------

test("zooming keeps the point under the pointer where it is", () => {
  const view = { x: 40, y: -20, k: 0.5 };
  const point = { x: 300, y: 200 };
  const onBoard = (v: typeof view) => ({ x: (point.x - v.x) / v.k, y: (point.y - v.y) / v.k });
  const zoomed = zoomAt(view, point, 1.5);
  expect(zoomed.k).toBeCloseTo(0.75);
  expect(onBoard(zoomed).x).toBeCloseTo(onBoard(view).x);
  expect(onBoard(zoomed).y).toBeCloseTo(onBoard(view).y);
});

test("zoom stops at its limits, and a view at a limit does not drift", () => {
  const far = zoomAt({ x: 0, y: 0, k: 1.5 }, { x: 100, y: 100 }, 4);
  expect(far.k).toBe(MAX_ZOOM);
  expect(zoomAt(far, { x: 100, y: 100 }, 2)).toEqual(far);
  const near = zoomAt({ x: 0, y: 0, k: 0.25 }, { x: 100, y: 100 }, 0.1);
  expect(near.k).toBe(MIN_ZOOM);
  expect(zoomAt(near, { x: 500, y: 9 }, 0.5)).toEqual(near);
});

test("a view fitted smaller than the least zoom is not pulled in by zooming out, and zooms in smoothly", () => {
  const fitted = { x: 10, y: 10, k: 0.12 };
  expect(zoomAt(fitted, { x: 200, y: 200 }, 0.8)).toEqual(fitted);
  expect(zoomAt(fitted, { x: 200, y: 200 }, 1.25).k).toBeCloseTo(0.15);
});

test("fitting shows everything, centred in the room the screen has left", () => {
  const bounds = { x: 0, y: 0, w: 2000, h: 1000 };
  const view = fitView(bounds, { w: 1000, h: 800 }, { inset: { top: 100, right: 0, bottom: 100, left: 0 } });
  expect(view.k).toBeCloseTo(0.5);
  expect(view.x).toBeCloseTo(0);
  // 600 of height left, the board is 500 tall on screen: 50 spare above and below, under the 100 kept clear.
  expect(view.y).toBeCloseTo(150);
});

test("fitting never zooms in past full size, and a board at a far corner is still centred", () => {
  const view = fitView({ x: 5000, y: 3000, w: 200, h: 100 }, { w: 1000, h: 800 });
  expect(view.k).toBe(1);
  const seen = visibleRect(view, { w: 1000, h: 800 });
  expect(seen.x + seen.w / 2).toBeCloseTo(5100);
  expect(seen.y + seen.h / 2).toBeCloseTo(3050);
});

test("fitting a very large board goes below the least zoom rather than hide part of it", () => {
  const bounds = { x: 0, y: 0, w: 1500, h: 12000 };
  const screen = { w: 1440, h: 900 };
  const view = fitView(bounds, screen);
  expect(view.k).toBeLessThan(MIN_ZOOM);
  const seen = visibleRect(view, screen);
  expect(seen.x).toBeLessThanOrEqual(bounds.x);
  expect(seen.y).toBeLessThanOrEqual(bounds.y);
  expect(seen.x + seen.w).toBeGreaterThanOrEqual(bounds.x + bounds.w);
  expect(seen.y + seen.h).toBeGreaterThanOrEqual(bounds.y + bounds.h);
});

test("fitting can be given its own limits (the overview map is far smaller than the board)", () => {
  const view = fitView({ x: 0, y: 0, w: 1000, h: 4000 }, { w: 160, h: 120 }, { inset: 10, min: 0, max: 10 });
  expect(view.k).toBeCloseTo(0.025);
  expect(view.x).toBeCloseTo(80 - 12.5);
  expect(view.y).toBeCloseTo(10);
});

test("a screen with no room, or nothing to show, gives a plain view instead of nonsense", () => {
  expect(fitView({ x: 0, y: 0, w: 0, h: 0 }, { w: 800, h: 600 })).toEqual({ x: 400, y: 300, k: 1 });
  const none = fitView({ x: 0, y: 0, w: 100, h: 100 }, { w: 0, h: 0 });
  expect(Number.isFinite(none.k) && none.k > 0).toBe(true);
});

test("the board opens on all of itself when that can still be read", () => {
  const screen = { w: 1440, h: 900 };
  const all = { x: 0, y: 0, w: 1400, h: 1000 };
  const row = { x: 400, y: 0, w: 1000, h: 500 };
  const view = openingView([all, row], screen);
  expect(view).toEqual(fitView(all, screen));
  expect(view.k).toBeGreaterThanOrEqual(LEGIBLE);
});

test("a board too big to read whole opens on the row of the sheet you came from", () => {
  const screen = { w: 1440, h: 900 };
  const all = { x: 0, y: 0, w: 1480, h: 5000 };
  const row = { x: 392, y: 1500, w: 1088, h: 900 };
  const sheet = { x: 1216, y: 1700, w: 264, h: 580 };
  expect(fitView(all, screen).k).toBeLessThan(LEGIBLE);
  expect(openingView([all, row, sheet], screen)).toEqual(fitView(row, screen));
});

test("on a screen too small for the row, it opens on the sheet alone, at a size that can be read", () => {
  const screen = { w: 390, h: 844 };
  const inset = { top: 76, right: 28, bottom: 148, left: 28 };
  const all = { x: 0, y: 0, w: 1480, h: 5000 };
  const row = { x: 392, y: 1500, w: 1088, h: 900 };
  const sheet = { x: 1216, y: 1700, w: 264, h: 580 };
  const view = openingView([all, row, sheet], screen, inset);
  expect(view).toEqual(fitView(sheet, screen, { inset }));
  expect(view.k).toBe(1);
  // Something bigger than the screen even by itself is still shown whole, down to the least zoom.
  const huge = { x: 0, y: 0, w: 3000, h: 9000 };
  expect(openingView([all, huge], screen, inset).k).toBe(MIN_ZOOM);
  expect(openingView([], screen, inset)).toEqual({ x: 0, y: 0, k: 1 });
});

test("the part of the board on screen follows the view", () => {
  expect(visibleRect({ x: -100, y: 50, k: 0.5 }, { w: 800, h: 600 })).toEqual({ x: 200, y: -100, w: 1600, h: 1200 });
});

test("centring on a point puts it in the middle of the screen at the same zoom", () => {
  const view = centreOn({ x: 0, y: 0, k: 0.5 }, { x: 1000, y: 400 }, { w: 800, h: 600 });
  expect(view).toEqual({ x: -100, y: 100, k: 0.5 });
});

test("revealing a card pans only as far as it must, and not at all when the card is in view", () => {
  const screen = { w: 800, h: 600 };
  const view = { x: 0, y: 0, k: 1 };
  expect(revealRect(view, { x: 100, y: 100, w: 200, h: 100 }, screen, 20)).toBe(view);
  // Off the right edge: pulled in until it is 20 clear of it.
  expect(revealRect(view, { x: 700, y: 100, w: 200, h: 100 }, screen, 20)).toEqual({ x: -120, y: 0, k: 1 });
  // Off the top left, zoomed out.
  expect(revealRect({ x: 0, y: 0, k: 0.5 }, { x: -200, y: -100, w: 100, h: 100 }, screen, 20)).toEqual({ x: 120, y: 70, k: 0.5 });
  // Bigger than the screen: its top left corner wins.
  expect(revealRect(view, { x: 900, y: 100, w: 2000, h: 100 }, screen, 20)).toEqual({ x: -880, y: 0, k: 1 });
});

test("the dots of the grid spread out as the board gets small, so they never crowd", () => {
  expect(gridStep(1)).toBe(24);
  expect(gridStep(1.6)).toBe(24);
  expect(gridStep(0.5)).toBe(48);
  expect(gridStep(0.2)).toBe(96);
  for (const k of [0.05, 0.12, 0.2, 0.33, 0.5, 0.75, 1, 1.6]) expect(gridStep(k) * k).toBeGreaterThanOrEqual(14);
});

test("a wheel or a pinch zooms a little at a time, however hard the wheel is spun", () => {
  expect(wheelFactor(0)).toBe(1);
  expect(wheelFactor(-10)).toBeGreaterThan(1);
  expect(wheelFactor(10)).toBeLessThan(1);
  expect(wheelFactor(-10) * wheelFactor(10)).toBeCloseTo(1);
  expect(wheelFactor(-1000)).toBe(wheelFactor(-30));
  expect(wheelFactor(1000)).toBeGreaterThan(0.7);
});
