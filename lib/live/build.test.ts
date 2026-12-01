import { expect, test } from "vitest";
import { buildStage } from "./build";

test("each pipeline line maps to a studio step and a hero at work", () => {
  expect(buildStage("Reading what you dropped in…", 0, 4)).toMatchObject({ step: 0, hero: "hex" });
  expect(buildStage("Writing the script…", 0, 4)).toMatchObject({ step: 0, hero: "hex" });
  expect(buildStage("Drawing the cover…", 0, 4)).toMatchObject({ step: 1, hero: "volt" });
  expect(buildStage("Inking the pages… 1 of 4 done", 1, 4)).toMatchObject({ step: 2 });
  expect(buildStage("Painting the poster…", 4, 4)).toMatchObject({ step: 4, hero: "bloom" });
});

test("the line names the hero and what they are doing", () => {
  expect(buildStage("Drawing the cover…", 0, 4).line).toBe("Volt is pencilling the cover");
  expect(buildStage("Inking the pages… 2 of 4 done", 2, 4).line).toMatch(/page 3/);
  expect(buildStage(undefined, 0, 4).line.length).toBeGreaterThan(0);
});

test("redrawing one sheet names that sheet, not a count", () => {
  expect(buildStage("Drawing…", 2, 3, "page 1")).toMatchObject({ line: "Gale is redrawing page 1" });
  expect(buildStage("Drawing the cover…", 2, 3, "the cover").line).toBe("Volt is redrawing the cover");
  // The poster after a new cover still says so.
  expect(buildStage("Painting the poster…", 3, 3, "the cover").line).toMatch(/poster/);
});
