import { expect, test } from "vitest";
import { appendPages } from "./pages";
import { continuationRequest, pageRange } from "./prompts";
import type { ComicPage, ComicScript } from "./types";

test("left to itself, a comic is four pages", () => {
  expect(pageRange(0, null)).toEqual({ min: 4, max: 4 });
});

test("a number someone picked is used exactly", () => {
  expect(pageRange(7, null)).toEqual({ min: 7, max: 7 });
  expect(pageRange(2, 600)).toEqual({ min: 2, max: 2 });
});

test("a video left to itself earns pages by its length", () => {
  expect(pageRange(0, 30)).toEqual({ min: 3, max: 4 });
  expect(pageRange(0, 600)).toEqual({ min: 9, max: 12 });
});

test("an old single still has no interior pages", () => {
  expect(pageRange(0, null, true)).toEqual({ min: 0, max: 0 });
});

test("a single grows into a book: new pages go in before the back cover", () => {
  const single: ComicPage[] = [
    { id: "cover", kind: "cover", status: "ready" },
    { id: "back", kind: "back", status: "ready" },
  ];
  expect(appendPages(single, ["a", "b"]).map((p) => p.id)).toEqual(["cover", "page-01", "page-02", "back"]);
});

test("a continuation keeps the comic's own story", () => {
  const script = { title: "CAT PATROL", logline: "A lighthouse cat keeps watch.", cover: { concept: "a cat on a rail", blurb: "" }, pages: [] } as unknown as ComicScript;
  const text = continuationRequest(script, "she meets a gull", []);
  expect(text).toContain("CAT PATROL");
  expect(text).toContain("she meets a gull");
});

test("with nothing said, a continuation is told to carry the story on", () => {
  const script = { title: "CAT PATROL", logline: "A lighthouse cat keeps watch.", cover: { concept: "a cat on a rail", blurb: "" }, pages: [{ summary: "She spots a ship.", panels: [] }] } as unknown as ComicScript;
  const text = continuationRequest(script, "", []);
  expect(text).toContain("She spots a ship.");
  expect(text).toContain("carry the story on");
});
