import { expect, test } from "vitest";
import { areaFor, chipSpot, fontSize, growBox, roomyBox, guessPanels, lettersFor, lettersPrompt, readMap, wanted, type Box } from "./letters";
import type { ScriptPanel } from "./types";

const panels: ScriptPanel[] = [
  { shot: "wide", action: "A bar at dusk.", dialogue: [{ speaker: "ANA", text: "We made it." }, { speaker: "DYLAN", text: "Barely." }], caption: "ONE LOUDOUN." },
  { shot: "close", action: "A glass slides down the bar.", dialogue: [{ speaker: "ANA", text: "  " }], sfx: "SSSHK" },
  { shot: "medium", action: "The lights go out.", dialogue: [] },
];

const inside = (box: Box, outer: Box = { x: 0, y: 0, w: 1, h: 1 }) =>
  box.x >= outer.x - 1e-9 && box.y >= outer.y - 1e-9 && box.x + box.w <= outer.x + outer.w + 1e-9 && box.y + box.h <= outer.y + outer.h + 1e-9;
const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;

test("the words to find on a page are its captions, balloons and sounds, in reading order", () => {
  expect(wanted(panels)).toEqual([
    { panel: 0, kind: "caption", index: 0, text: "ONE LOUDOUN." },
    { panel: 0, kind: "balloon", index: 0, text: "We made it." },
    { panel: 0, kind: "balloon", index: 1, text: "Barely." },
    // A balloon with nothing in it is not on the page; its place in the panel is still its own.
    { panel: 1, kind: "sfx", index: 0, text: "SSSHK" },
  ]);
});

test("a guessed page layout gives every panel its own space on the page", () => {
  for (let count = 1; count <= 7; count += 1) {
    const boxes = guessPanels(count);
    expect(boxes).toHaveLength(count);
    for (const box of boxes) {
      expect(inside(box), `${count} panels`).toBe(true);
      expect(box.w).toBeGreaterThan(0.2);
      expect(box.h).toBeGreaterThan(0.1);
    }
    for (let a = 0; a < count; a += 1) for (let b = a + 1; b < count; b += 1) expect(overlap(boxes[a], boxes[b]), `${count}: ${a} and ${b}`).toBe(false);
  }
  expect(guessPanels(0)).toEqual([]);
});

test("what the model saw is read as fractions of the page", () => {
  const map = readMap(
    {
      panels: [
        { panel: 1, box: [20, 30, 400, 970] },
        { panel: 2, box: [420, 30, 700, 480] },
        { panel: 3, box: [420, 500, 700, 970] },
      ],
      letters: [
        { panel: 1, kind: "caption", index: 1, box: [30, 40, 90, 400] },
        { panel: 1, kind: "balloon", index: 1, box: [100, 500, 200, 800] },
        { panel: 1, kind: "balloon", index: 2, box: [220, 100, 300, 350] },
        { panel: 2, kind: "sfx", index: 1, box: [500, 100, 600, 400] },
      ],
    },
    panels,
  );
  expect(map.seen).toBe(4);
  expect(map.panels[0]).toEqual({ panel: 0, x: 0.03, y: 0.02, w: 0.94, h: 0.38, seen: true });
  expect(map.letters).toHaveLength(4);
  const second = map.letters.find((l) => l.kind === "balloon" && l.panel === 0 && l.index === 1)!;
  expect(second.x).toBeCloseTo(0.1);
  expect(second.y).toBeCloseTo(0.22);
  expect(second.w).toBeCloseTo(0.25);
  expect(second.h).toBeCloseTo(0.08);
  expect(second.seen).toBe(true);
});

test("nonsense from the model is dropped, and a box given backwards is turned round", () => {
  const map = readMap(
    {
      panels: [
        { panel: 1, box: [400, 970, 20, 30] }, // corners swapped
        { panel: 9, box: [0, 0, 100, 100] }, // no such panel
        { panel: 2, box: [420, 30, 421, 31] }, // a speck
        { panel: 3, box: "everywhere" },
      ],
      letters: [
        { panel: 1, kind: "balloon", index: 1, box: [-50, 500, 200, 1400] }, // off the page: clipped to it
        { panel: 1, kind: "balloon", index: 1, box: [600, 600, 700, 700] }, // the same balloon again: the first stands
        { panel: 1, kind: "balloon", index: 5, box: [100, 100, 200, 200] }, // the panel has no fifth balloon
        { panel: 2, kind: "caption", index: 1, box: [500, 100, 600, 400] }, // panel 2 has no caption
        { panel: 1, kind: "thought", index: 1, box: [100, 100, 200, 200] },
        { panel: 3, kind: "sfx", index: 1, box: [0, 0, 1000, 1000] }, // panel 3 has no sound
        "balloon",
        null,
      ],
    },
    panels,
  );
  expect(map.panels[0]).toMatchObject({ panel: 0, x: 0.03, y: 0.02, w: 0.94, h: 0.38, seen: true });
  expect(map.panels[1].seen).toBe(false);
  expect(map.panels[2].seen).toBe(false);
  expect(map.panels).toHaveLength(3);
  const first = map.letters.find((l) => l.kind === "balloon" && l.panel === 0 && l.index === 0)!;
  expect(first.seen).toBe(true);
  expect(inside(first)).toBe(true);
  expect(first.y).toBe(0);
  expect(first.x + first.w).toBeCloseTo(1);
  expect(map.seen).toBe(1);
});

test("words the model did not find are still given a place, inside their panel", () => {
  const map = readMap({ panels: [{ panel: 1, box: [20, 30, 400, 970] }], letters: [] }, panels);
  expect(map.seen).toBe(0);
  // Every word on the page has a box, found or not.
  expect(map.letters.map((l) => `${l.panel}:${l.kind}:${l.index}`).sort()).toEqual(["0:balloon:0", "0:balloon:1", "0:caption:0", "1:sfx:0"]);
  for (const letter of map.letters) {
    expect(letter.seen).toBe(false);
    expect(inside(letter, map.panels[letter.panel]), `${letter.kind} in panel ${letter.panel}`).toBe(true);
  }
  // Two balloons in one panel do not land on top of each other.
  const [a, b] = map.letters.filter((l) => l.kind === "balloon" && l.panel === 0);
  expect(overlap(a, b)).toBe(false);
});

test("an answer that is not a map at all still gives a whole, guessed one", () => {
  for (const junk of [null, undefined, "sorry", 12, [], { panels: "none" }]) {
    const map = readMap(junk, panels);
    expect(map.seen).toBe(0);
    expect(map.panels).toHaveLength(3);
    expect(map.letters).toHaveLength(4);
    expect(map.panels.every((p) => !p.seen && inside(p))).toBe(true);
  }
});

test("the boxes follow a draft: a new balloon gets a place, a removed one gives its place up", () => {
  const map = readMap(
    { panels: [{ panel: 1, box: [20, 30, 400, 970] }], letters: [{ panel: 1, kind: "balloon", index: 1, box: [100, 500, 200, 800] }] },
    panels,
  );
  const draft: ScriptPanel[] = [
    { ...panels[0], dialogue: [panels[0].dialogue[0]], caption: "" }, // second balloon and the caption taken away
    panels[1],
    { ...panels[2], dialogue: [{ speaker: "DYLAN", text: "" }], sfx: "KLIK" }, // a new, still empty balloon and a new sound
  ];
  const letters = lettersFor(map, draft);
  // (An empty balloon is still a balloon: somewhere to type.)
  expect(letters.map((l) => `${l.panel}:${l.kind}:${l.index}`).sort()).toEqual(["0:balloon:0", "0:caption:0", "1:balloon:0", "1:sfx:0", "2:balloon:0", "2:sfx:0"]);
  // What was found keeps the place it was found in.
  expect(letters.find((l) => l.panel === 0 && l.kind === "balloon")).toMatchObject({ seen: true, y: 0.1 });
  // A caption that was on the page and is now empty keeps its box, so it can be seen going.
  expect(letters.find((l) => l.panel === 0 && l.kind === "caption")).toBeDefined();
  // New ones sit inside their panel.
  for (const letter of letters.filter((l) => l.panel === 2)) expect(inside(letter, map.panels[2])).toBe(true);
});

test("a box grows with its words, about its middle, and stays where it may", () => {
  const box: Box = { x: 0.4, y: 0.3, w: 0.2, h: 0.1 };
  const panel: Box = { x: 0.05, y: 0.05, w: 0.9, h: 0.5 };
  expect(growBox(box, "We made it.", "We made it.", panel)).toEqual(box);
  expect(growBox(box, "We made it.", "Yes.", panel)).toEqual(box);
  const bigger = growBox(box, "We made it.", "We made it, and nobody is ever going to believe how.", panel);
  expect(bigger.w * bigger.h).toBeGreaterThan(box.w * box.h * 2);
  expect(bigger.x + bigger.w / 2).toBeCloseTo(0.5);
  expect(bigger.y + bigger.h / 2).toBeCloseTo(0.35);
  expect(inside(bigger, panel)).toBe(true);
  // However much is typed, the box never leaves the panel it belongs to.
  const huge = growBox(box, "Hi.", "word ".repeat(200), panel);
  expect(inside(huge, panel)).toBe(true);
  // Pushed against an edge, it grows inward rather than off it.
  const edge = growBox({ x: 0.06, y: 0.06, w: 0.2, h: 0.1 }, "Hi.", "A much, much longer line of dialogue than before.", panel);
  expect(inside(edge, panel)).toBe(true);
  // Words where there were none (a new balloon) start from a sensible size.
  expect(growBox(box, "", "Hello there.", panel)).toEqual(box);
});

test("lettering is sized to fill its box: bigger in a bigger box, smaller with more words", () => {
  const few = fontSize(200, 80, "We made it.");
  expect(fontSize(400, 160, "We made it.")).toBeGreaterThan(few);
  expect(fontSize(200, 80, "We made it, and nobody is ever going to believe how we did it.")).toBeLessThan(few);
  for (const size of [fontSize(10, 10, "A very long line that cannot possibly fit."), fontSize(2000, 2000, "Hi"), fontSize(200, 80, "")]) {
    expect(size).toBeGreaterThanOrEqual(9);
    expect(size).toBeLessThanOrEqual(44);
  }
});

test("the question names every panel and quotes the words to find", () => {
  const prompt = lettersPrompt(panels);
  expect(prompt).toContain("3 panels");
  expect(prompt).toContain('"We made it."');
  expect(prompt).toContain('"SSSHK"');
  expect(prompt).toContain("Panel 3");
  expect(prompt).not.toContain('"  "');
});

test("a panel's number sits in a corner of the panel that has no words in it", () => {
  const panel: Box = { x: 0.5, y: 0, w: 0.5, h: 0.5 };
  const chip = { w: 0.08, h: 0.05 };
  // Nothing in the way: top right, where a reader looks for it.
  const free = chipSpot(panel, [], chip);
  expect(free.x).toBeGreaterThan(0.85);
  expect(free.y).toBeLessThan(0.05);
  // A balloon in the top right corner: the number moves to the top left.
  const balloon: Box = { x: 0.78, y: 0.02, w: 0.2, h: 0.12 };
  const moved = chipSpot(panel, [balloon], chip);
  expect(overlap({ ...moved, ...chip }, balloon)).toBe(false);
  expect(moved.x).toBeLessThan(0.6);
  expect(moved.y).toBeLessThan(0.05);
  // Words along the whole top: the number drops to the bottom.
  const caption: Box = { x: 0.5, y: 0, w: 0.5, h: 0.1 };
  const low = chipSpot(panel, [caption], chip);
  expect(overlap({ ...low, ...chip }, caption)).toBe(false);
  expect(low.y).toBeGreaterThan(0.4);
  // Every corner taken: it still has a place, inside the panel.
  const all: Box[] = [
    { x: 0.5, y: 0, w: 0.5, h: 0.1 },
    { x: 0.5, y: 0.4, w: 0.5, h: 0.1 },
  ];
  expect(inside({ ...chipSpot(panel, all, chip), ...chip }, panel)).toBe(true);
  // A panel smaller than the number keeps it on the page all the same.
  const tiny = chipSpot({ x: 0.97, y: 0.97, w: 0.03, h: 0.03 }, [], chip);
  expect(inside({ ...tiny, ...chip })).toBe(true);
});

test("a box is given the room its words need to be read, and no more than its panel has", () => {
  const page = { width: 400, height: 600 };
  const panel: Box = { x: 0, y: 0, w: 0.5, h: 0.5 }; // 200 × 300 px
  const small: Box = { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }; // 80 × 60 px
  const long = "Wait, is the whole plaza about to lose power? Everybody look up at those lights right now!";
  // Room enough already: left as it is.
  expect(roomyBox(small, panel, page, "Hi.")).toEqual(small);
  // Too small for its words: it grows about its middle until they fit at a readable size.
  const roomy = roomyBox(small, panel, page, long);
  expect(roomy.w * page.width * roomy.h * page.height).toBeGreaterThanOrEqual(areaFor(long, 10) - 1);
  expect(inside(roomy, panel)).toBe(true);
  expect(fontSize(roomy.w * page.width, roomy.h * page.height, long)).toBeGreaterThanOrEqual(10);
  // More words than the panel can hold: it takes the panel and stops there.
  const flood = roomyBox(small, panel, page, "word ".repeat(400));
  expect(inside(flood, panel)).toBe(true);
  expect(flood.w).toBeCloseTo(panel.w);
  expect(flood.h).toBeCloseTo(panel.h);
  // More words need more room.
  expect(areaFor(long, 10)).toBeGreaterThan(areaFor("Hi.", 10));
  expect(areaFor(long, 12)).toBeGreaterThan(areaFor(long, 10));
});
