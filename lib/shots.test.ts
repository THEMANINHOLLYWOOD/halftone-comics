import { expect, test } from "vitest";
import { cameraLine, hasWide, pageLayout, parseShot, shotLabel, shotNotes, shotOf, tidyShots, SHOT_ANGLES, SHOT_SIZES } from "./shots";
import type { ScriptPanel } from "./types";

const panel = (over: Partial<ScriptPanel> = {}): ScriptPanel => ({ shot: "", action: "Something happens.", dialogue: [], ...over });
const shot = (size: ScriptPanel["size"], angle: ScriptPanel["angle"] = "eye level", purpose = "") =>
  panel({ size, angle, purpose, shot: shotLabel(size!, angle!) });

test("the vocabulary is the five sizes and six angles a script may use", () => {
  expect(SHOT_SIZES).toEqual(["extreme wide", "wide", "medium", "close", "extreme close"]);
  expect(SHOT_ANGLES).toEqual(["eye level", "low", "high", "overhead", "over the shoulder", "point of view"]);
});

test("a shot written in free words is read for its size and angle", () => {
  expect(parseShot("wide establishing shot")).toEqual({ size: "wide" });
  expect(parseShot("Low-angle close-up")).toEqual({ size: "close", angle: "low" });
  expect(parseShot("EXTREME CLOSE UP on the clock")).toEqual({ size: "extreme close" });
  expect(parseShot("extreme wide, bird's-eye view")).toEqual({ size: "extreme wide", angle: "overhead" });
  expect(parseShot("medium shot")).toEqual({ size: "medium" });
  expect(parseShot("over-the-shoulder two-shot")).toEqual({ size: "medium", angle: "over the shoulder" });
  expect(parseShot("POV through the windscreen")).toEqual({ angle: "point of view" });
  expect(parseShot("high angle long shot")).toEqual({ size: "wide", angle: "high" });
  expect(parseShot("something dramatic")).toEqual({});
});

test("a panel's own size and angle win; free words fill in; medium at eye level is the fallback", () => {
  expect(shotOf(panel({ size: "close", angle: "high", shot: "wide shot" }))).toEqual({ size: "close", angle: "high" });
  expect(shotOf(panel({ shot: "low-angle wide shot" }))).toEqual({ size: "wide", angle: "low" });
  expect(shotOf(panel({ shot: "" }))).toEqual({ size: "medium", angle: "eye level" });
  // Values a model made up are not trusted.
  expect(shotOf(panel({ size: "gigantic" as never, angle: "sideways" as never, shot: "close-up" }))).toEqual({ size: "close", angle: "eye level" });
});

test("shots are labelled the way a script names them", () => {
  expect(shotLabel("extreme wide", "high")).toBe("Extreme wide shot, high angle");
  expect(shotLabel("close", "eye level")).toBe("Close shot, eye level");
  expect(shotLabel("medium", "over the shoulder")).toBe("Medium shot, over the shoulder");
  expect(shotLabel("wide", "point of view")).toBe("Wide shot, point of view");
  // And the label reads back as the same shot.
  for (const size of SHOT_SIZES) for (const angle of SHOT_ANGLES) expect(parseShot(shotLabel(size, angle))).toEqual({ size, angle });
});

test("the camera line tells the artist how to compose the frame, in plain words", () => {
  const wide = cameraLine(shot("extreme wide", "high", "establish the plaza, make it feel vast"));
  expect(wide).toMatch(/^EXTREME WIDE SHOT/);
  expect(wide).toMatch(/tiny/);
  expect(wide).toMatch(/looking down/);
  expect(wide).toContain("Purpose: establish the plaza, make it feel vast.");
  expect(cameraLine(shot("extreme close", "eye level"))).toMatch(/one detail fills the whole panel/);
  expect(cameraLine(shot("medium", "over the shoulder"))).toMatch(/behind one character's shoulder/);
  expect(cameraLine(shot("wide", "point of view"))).toMatch(/through a character's own eyes/);
  expect(cameraLine(shot("close", "low"))).toMatch(/looking up/);
});

test("an older panel with only free words keeps them as its camera line", () => {
  expect(cameraLine(panel({ shot: "wide establishing shot" }))).toBe("wide establishing shot.");
  expect(cameraLine(panel({ shot: "" }))).toBe("");
});

test("panel sizes follow the shot: wides run the full width, close shots share a tier", () => {
  const layout = pageLayout([shot("extreme wide", "high"), shot("medium"), shot("close", "low"), shot("extreme close"), shot("close"), shot("extreme close", "high")]);
  expect(layout).toMatch(/^6 panels in 3 tiers/);
  expect(layout).toContain("Tier 1: panel 1 alone, running the full width of the page");
  expect(layout).toContain("Tier 2: panels 2 and 3 side by side");
  expect(layout).toContain("Tier 3: panels 4, 5 and 6 side by side");
  // The widest view is the biggest thing on the page.
  expect(layout).toMatch(/Tier 1:[^.]*the tallest tier/);
});

test("a wide in the middle of a page gets its own tier there, and a lone close shot still fills its row", () => {
  const layout = pageLayout([shot("close"), shot("medium", "low"), shot("wide", "low"), shot("extreme close")]);
  expect(layout).toMatch(/^4 panels in 3 tiers/);
  expect(layout).toContain("Tier 1: panels 1 and 2 side by side");
  expect(layout).toContain("Tier 2: panel 3 alone, running the full width of the page");
  expect(layout).toContain("Tier 3: panel 4 alone");
});

test("one panel is a splash; a page of older free-worded panels keeps the plain layout hints", () => {
  expect(pageLayout([shot("extreme wide", "low")])).toBe("1 panel: a single full-page splash panel.");
  const old = pageLayout([panel({ shot: "wide shot" }), panel({ shot: "close-up" }), panel({ shot: "medium shot" })]);
  expect(old).toBe("3 panels, read left to right and top to bottom: three tiers, each one wide panel.");
});

test("a page shows its place when one of its panels is a wide", () => {
  expect(hasWide([shot("close"), shot("wide")])).toBe(true);
  expect(hasWide([shot("extreme wide")])).toBe(true);
  expect(hasWide([panel({ shot: "wide establishing shot" })])).toBe(true);
  expect(hasWide([shot("close"), shot("medium"), shot("extreme close")])).toBe(false);
});

test("the same shot twice in a row is cut to a new angle, and the label follows", () => {
  const fixed = tidyShots([shot("medium"), shot("medium"), shot("medium"), shot("close", "low"), shot("close", "low")]);
  expect(fixed.map((p) => `${p.size}/${p.angle}`)).toEqual(["medium/eye level", "medium/low", "medium/eye level", "close/low", "close/eye level"]);
  expect(fixed[1].shot).toBe("Medium shot, low angle");
  // Nothing else about the panels changes, and a page already varied is left alone.
  expect(fixed[1].action).toBe("Something happens.");
  const fine = [shot("wide", "high"), shot("close"), shot("extreme close", "low")];
  expect(tidyShots(fine)).toEqual(fine);
});

test("tidying fills in the label and drops made-up sizes", () => {
  const [a, b] = tidyShots([panel({ size: "wide", angle: "low", shot: "" }), panel({ size: "huge" as never, angle: "low", shot: "close-up" })]);
  expect(a.shot).toBe("Wide shot, low angle");
  expect(b).toMatchObject({ size: "close", angle: "low", shot: "Close shot, low angle" });
  // An older free-worded panel is left exactly as it was written.
  const old = panel({ shot: "dramatic splash" });
  expect(tidyShots([old])).toEqual([old]);
});

test("a script is checked against the film grammar", () => {
  const good = [
    { summary: "", panels: [shot("extreme wide", "high"), shot("medium"), shot("close", "low"), shot("extreme close")] },
    { summary: "", panels: [shot("wide", "low"), shot("close"), shot("medium", "over the shoulder")] },
  ];
  expect(shotNotes(good)).toEqual([]);

  const flat = [
    { summary: "", panels: [shot("medium"), shot("medium"), shot("close"), shot("close", "low")] },
    { summary: "", panels: [shot("medium"), shot("close"), shot("medium"), shot("close")] },
  ];
  const notes = shotNotes(flat);
  expect(notes).toContain("The book does not open on a wide establishing shot.");
  expect(notes).toContain("Page 1, panels 1 and 2 are the same shot (medium, eye level).");
  expect(notes).toContain("Page 1, panels 3 and 4 are the same size (close).");
  expect(notes).toContain("No panel in the book is a wide or extreme wide shot.");
  expect(notes).toContain("Page 2 uses only 2 shot sizes across 4 panels.");
  expect(notes).toContain("No panel in the book is an extreme close insert.");
});
