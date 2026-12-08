import { expect, test } from "vitest";
import { editBody, EMPTY, setSpot, spotText, wordsChanged, type Draft } from "./drafts";
import type { ScriptPanel } from "./types";

const panels: ScriptPanel[] = [
  { shot: "wide", action: "A bar at dusk.", dialogue: [{ speaker: "ANA", text: "We made it." }, { speaker: "DYLAN", text: "Barely." }], caption: "ONE LOUDOUN." },
  { shot: "close", action: "A glass slides down the bar.", dialogue: [], sfx: "SSSHK" },
];

test("a spot's text is read from where it lives in the panel", () => {
  expect(spotText(panels, { kind: "balloon", panel: 0, index: 1 })).toBe("Barely.");
  expect(spotText(panels, { kind: "caption", panel: 0 })).toBe("ONE LOUDOUN.");
  expect(spotText(panels, { kind: "sfx", panel: 1 })).toBe("SSSHK");
  expect(spotText(panels, { kind: "action", panel: 1 })).toBe("A glass slides down the bar.");
  // Nothing there: empty, never a throw.
  expect(spotText(panels, { kind: "balloon", panel: 1, index: 0 })).toBe("");
  expect(spotText(panels, { kind: "caption", panel: 7 })).toBe("");
});

test("typing in a spot changes that text and nothing else, without touching the original", () => {
  const next = setSpot(panels, { kind: "balloon", panel: 0, index: 1 }, "By a mile.");
  expect(next[0].dialogue[1]).toEqual({ speaker: "DYLAN", text: "By a mile." });
  expect(next[0].dialogue[0]).toEqual(panels[0].dialogue[0]);
  expect(next[1]).toBe(panels[1]);
  expect(panels[0].dialogue[1].text).toBe("Barely.");
  expect(setSpot(panels, { kind: "caption", panel: 1 }, "LATER.")[1].caption).toBe("LATER.");
  expect(setSpot(panels, { kind: "sfx", panel: 0 }, "CLINK")[0].sfx).toBe("CLINK");
  expect(setSpot(panels, { kind: "action", panel: 0 }, "A rooftop at night.")[0].action).toBe("A rooftop at night.");
});

test("a spot that is not on the page is left alone", () => {
  expect(setSpot(panels, { kind: "balloon", panel: 1, index: 2 }, "Hello")).toEqual(panels);
  expect(setSpot(panels, { kind: "caption", panel: 9 }, "Hello")).toEqual(panels);
});

test("words count as changed only when they differ from the page as written", () => {
  const same: Draft = { ...EMPTY, panels: panels.map((p) => ({ ...p })) };
  expect(wordsChanged("page", same, { panels })).toBe(false);
  expect(wordsChanged("page", { ...EMPTY, panels: setSpot(panels, { kind: "sfx", panel: 1 }, "CRASH") }, { panels })).toBe(true);
  expect(wordsChanged("page", EMPTY, { panels })).toBe(false);
  const cover = { title: "PIANISSIMO", blurb: "", concept: "A pianist." };
  expect(wordsChanged("cover", { ...EMPTY, cover: { ...cover } }, { cover })).toBe(false);
  expect(wordsChanged("cover", { ...EMPTY, cover: { ...cover, title: "FORTISSIMO" } }, { cover })).toBe(true);
  expect(wordsChanged("back", { ...EMPTY, back: " A quiet room. " }, { back: "A quiet room." })).toBe(false);
  expect(wordsChanged("back", { ...EMPTY, back: "A loud room." }, { back: "A quiet room." })).toBe(true);
});

test("the request carries only what was changed", () => {
  expect(editBody("page", EMPTY, { panels }, {})).toEqual({});
  const reworded = { ...EMPTY, panels: setSpot(panels, { kind: "caption", panel: 0 }, "ASHBURN.") };
  expect(editBody("page", reworded, { panels }, {})).toEqual({ panels: reworded.panels });
  // A note takes the marks with it; marks alone say nothing.
  expect(editBody("page", { ...EMPTY, note: " Make it night. " }, { panels }, { marks: [[[0.1, 0.2]]] })).toEqual({ prompt: "Make it night.", marks: [[[0.1, 0.2]]] });
  expect(editBody("page", EMPTY, { panels }, { marks: [[[0.1, 0.2]]] })).toEqual({});
  const upload = { ref: "uploads/x", name: "a.jpg", mime: "image/jpeg", size: 1 };
  expect(editBody("page", EMPTY, { panels }, { uploads: [upload], artist: "openai/gpt-image-2" })).toEqual({ uploads: [upload], artist: "openai/gpt-image-2" });
  const cover = { title: "PIANISSIMO", blurb: "", concept: "A pianist." };
  expect(editBody("cover", { ...EMPTY, cover: { ...cover, blurb: "ONE NIGHT ONLY" } }, { cover }, {})).toEqual({ cover: { ...cover, blurb: "ONE NIGHT ONLY" } });
  expect(editBody("back", { ...EMPTY, back: "A loud room." }, { back: "A quiet room." }, {})).toEqual({ back: "A loud room." });
});
