import { expect, test } from "vitest";
import { backChange, cleanPanels, coverChange, pageChange } from "./edits";
import type { ScriptPage, ScriptPanel } from "./types";

const panel = (over: Partial<ScriptPanel> = {}): ScriptPanel => ({
  shot: "wide shot",
  action: "Maya runs down the pier.",
  dialogue: [{ speaker: "MAYA", text: "Wait for me!" }],
  ...over,
});
const page = (...panels: ScriptPanel[]): ScriptPage => ({ summary: "the pier", panels });

test("nothing changed means nothing to say", () => {
  expect(pageChange(page(panel(), panel()), page(panel(), panel()))).toEqual({ fresh: false, text: "" });
});

test("a reworded balloon is described by panel, with the exact new words", () => {
  const after = page(panel(), panel({ dialogue: [{ speaker: "MAYA", text: "Hold the boat!" }] }));
  const change = pageChange(page(panel(), panel()), after);
  expect(change.fresh).toBe(false);
  expect(change.text).toBe('In panel 2, the balloons now read, in order: MAYA: "Hold the boat!".');
});

test("captions, sound effects and what is drawn are each called out", () => {
  const before = page(panel({ caption: "Dawn.", sfx: "SPLASH" }));
  const after = page(panel({ caption: "Dusk.", sfx: "", action: "Maya dives off the pier." }));
  const { text } = pageChange(before, after);
  expect(text).toContain("Panel 1 now shows: wide shot. Maya dives off the pier.");
  expect(text).toContain('In panel 1, the caption box now reads: "Dusk."');
  expect(text).toContain("In panel 1, take out the sound effect.");
});

test("taking every balloon out of a panel says so", () => {
  const { text } = pageChange(page(panel()), page(panel({ dialogue: [] })));
  expect(text).toBe("In panel 1, take out every speech balloon.");
});

test("adding or removing a panel means drawing the page afresh", () => {
  expect(pageChange(page(panel()), page(panel(), panel())).fresh).toBe(true);
  expect(pageChange(page(panel(), panel()), page(panel())).fresh).toBe(true);
});

test("panels from a request are tidied: trimmed, clipped, empty ones dropped", () => {
  const panels = cleanPanels([
    {
      shot: "  close-up ",
      action: " She smiles. ",
      dialogue: [{ speaker: " maya ", text: "  Hi.  " }, { speaker: "BO", text: "   " }, "junk"],
      caption: "  ",
      sfx: " zap ",
      timestamp: 12,
    },
    { shot: "wide", action: "   " },
    "junk",
  ]);
  expect(panels).toEqual([
    { shot: "close-up", action: "She smiles.", dialogue: [{ speaker: "maya", text: "Hi." }], sfx: "zap", timestamp: 12 },
  ]);
});

test("a page keeps at most seven panels and three balloons each, and long lines are clipped", () => {
  const many = Array.from({ length: 10 }, () => ({
    shot: "s",
    action: "a".repeat(900),
    dialogue: Array.from({ length: 6 }, () => ({ speaker: "A", text: "t".repeat(500) })),
  }));
  const panels = cleanPanels(many)!;
  expect(panels).toHaveLength(7);
  expect(panels[0].dialogue).toHaveLength(3);
  expect(panels[0].action.length).toBe(400);
  expect(panels[0].dialogue[0].text.length).toBe(160);
});

test("anything that is not a list of panels is refused", () => {
  expect(cleanPanels(undefined)).toBeNull();
  expect(cleanPanels("words")).toBeNull();
  expect(cleanPanels([{ shot: "x" }])).toBeNull();
});

test("cover changes spell out the new title and blurb letter for letter", () => {
  const before = { title: "CAT PATROL", blurb: "She never sleeps!", concept: "a cat on a rail" };
  expect(coverChange(before, before)).toBe("");
  expect(coverChange(before, { ...before, title: "CAT WATCH" })).toBe('The masthead title now reads exactly: "CAT WATCH".');
  expect(coverChange(before, { ...before, blurb: "" })).toBe("Take the cover blurb off.");
  const all = coverChange(before, { title: "X", blurb: "New!", concept: "a cat on a roof" });
  expect(all).toContain('The cover blurb now reads exactly: "New!".');
  expect(all).toContain("The cover image now shows: a cat on a roof");
});

test("a back cover change says what it shows now", () => {
  expect(backChange("the harbour", "the harbour")).toBe("");
  expect(backChange("the harbour", "the lighthouse at night")).toBe("The back cover now shows: the lighthouse at night");
});

test("a panel's chosen shot survives an edit of its words; made-up shots are dropped", () => {
  const panels = cleanPanels([
    { shot: "Wide shot, low angle", size: "wide", angle: "low", purpose: "  establish the pier ", action: "The pier.", dialogue: [] },
    { shot: "close-up", size: "gigantic", angle: 7, purpose: 3, action: "A face.", dialogue: [] },
  ]);
  expect(panels).toEqual([
    { shot: "Wide shot, low angle", size: "wide", angle: "low", purpose: "establish the pier", action: "The pier.", dialogue: [] },
    { shot: "close-up", action: "A face.", dialogue: [] },
  ]);
});
