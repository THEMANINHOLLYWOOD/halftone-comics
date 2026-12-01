import { expect, test } from "vitest";
import { cleanPlan, placedRefs, planBrief, sheetOf } from "./plan";

test("a plan keeps what the maker said about each sheet, in book order", () => {
  const plan = cleanPlan(
    [
      { slot: "back", note: "  they wave goodbye  ", photos: [] },
      { slot: 2, note: "the storm hits", photos: [1, 0] },
      { slot: "cover", photos: [0] },
    ],
    2,
    4,
  );
  expect(plan).toEqual([
    { slot: "cover", photos: [0] },
    { slot: 2, note: "the storm hits", photos: [1, 0] },
    { slot: "back", note: "they wave goodbye", photos: [] },
  ]);
});

test("a plan drops what it cannot use", () => {
  const plan = cleanPlan(
    [
      { slot: 5, note: "past the last page" },
      { slot: 0, note: "no page zero" },
      { slot: 1.5, note: "not a page" },
      { slot: "inside", note: "not a sheet" },
      { slot: 1, note: "   ", photos: [] },
      { slot: 2, photos: [9, -1, "x", 1, 1, 0, 0] },
      { slot: 2, note: "said twice: the first one stands" },
      null,
      "junk",
    ],
    2,
    4,
  );
  expect(plan).toEqual([{ slot: 2, photos: [1, 0] }]);
  expect(cleanPlan("nope", 3, 4)).toEqual([]);
});

test("a sheet takes at most three photos and a note of a sensible length", () => {
  const [entry] = cleanPlan([{ slot: 1, note: "x".repeat(2000), photos: [0, 1, 2, 3, 4] }], 5, 1);
  expect(entry.photos).toEqual([0, 1, 2]);
  expect(entry.note?.length).toBe(600);
});

test("sheets are named the way the comic names them", () => {
  expect(sheetOf("cover")).toBe("cover");
  expect(sheetOf("back")).toBe("back");
  expect(sheetOf(3)).toBe("page-03");
  expect(sheetOf(12)).toBe("page-12");
});

test("the writer is told the layout in plain words, by photo name", () => {
  const names = ["beach.jpg", "dog.png"];
  const brief = planBrief(
    [
      { slot: "cover", photos: [0] },
      { slot: 2, note: "the storm hits", photos: [1, 0] },
      { slot: "back", note: "they wave goodbye", photos: [] },
    ],
    (i) => names[i],
  );
  expect(brief).toContain('Front cover: built around the photo "beach.jpg"');
  expect(brief).toContain('Page 2: the storm hits. Built around the photos "dog.png" and "beach.jpg"');
  expect(brief).toContain("Back cover: they wave goodbye");
  expect(brief).not.toContain("Page 1");
});

test("a photo that never arrived is left out of the brief; an empty plan says nothing", () => {
  expect(planBrief([{ slot: 1, photos: [3] }], () => undefined)).toBe("");
  expect(planBrief([], () => "a.jpg")).toBe("");
});

test("placed photos become references for their own sheet", () => {
  const photos = [
    { upload: 0, file: "private/k/refs/photo-01.jpg", label: "beach.jpg" },
    { upload: 2, file: "private/k/refs/photo-02.jpg", label: "dog.png" },
    { file: "private/k/refs/photo-03.jpg", label: "lead image from a link" },
  ];
  const refs = placedRefs(
    [
      { slot: "cover", photos: [0] },
      { slot: 3, photos: [2, 1] },
    ],
    photos,
  );
  expect(refs).toEqual([
    { file: "private/k/refs/photo-01.jpg", label: "beach.jpg", role: "placed", sheet: "cover" },
    { file: "private/k/refs/photo-02.jpg", label: "dog.png", role: "placed", sheet: "page-03" },
  ]);
});
