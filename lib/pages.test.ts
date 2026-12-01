import { expect, test } from "vitest";
import { appendPages, highestPageId, pageNumber, withoutPage } from "./pages";
import type { ComicPage, ComicScript } from "./types";

const sheet = (id: string, kind: ComicPage["kind"] = "page"): ComicPage => ({ id, kind, status: "ready" });
const book = (...ids: string[]): ComicPage[] => [sheet("cover", "cover"), ...ids.map((id) => sheet(id)), sheet("back", "back")];

test("a page's number is where it sits among the story pages, not what its id says", () => {
  const pages = book("page-01", "page-03", "page-07");
  expect(pageNumber(pages, "page-01")).toBe(1);
  expect(pageNumber(pages, "page-03")).toBe(2);
  expect(pageNumber(pages, "page-07")).toBe(3);
});

test("the covers have no page number", () => {
  const pages = book("page-01");
  expect(pageNumber(pages, "cover")).toBe(0);
  expect(pageNumber(pages, "back")).toBe(0);
  expect(pageNumber(pages, "page-99")).toBe(0);
});

test("new pages go in before the back cover, numbered on from the highest id", () => {
  const more = appendPages(book("page-01", "page-02"), ["c", "d"]);
  expect(more.map((p) => p.id)).toEqual(["cover", "page-01", "page-02", "page-03", "page-04", "back"]);
  expect(more[3]).toMatchObject({ status: "pending", caption: "c", kind: "page" });
});

test("a removed page's id is never handed out again", () => {
  // page-03 was the last page and was removed; the comic remembers 3 was used.
  const more = appendPages(book("page-01", "page-02"), ["new"], 3);
  expect(more.map((p) => p.id)).toEqual(["cover", "page-01", "page-02", "page-04", "back"]);
});

test("the highest page id counts every story page", () => {
  expect(highestPageId(book("page-02", "page-11", "page-04"))).toBe(11);
  expect(highestPageId(book())).toBe(0);
});

test("removing a page takes its script page with it and keeps the rest lined up", () => {
  const script = { pages: [{ summary: "one", panels: [] }, { summary: "two", panels: [] }, { summary: "three", panels: [] }] } as unknown as ComicScript;
  const out = withoutPage(book("page-01", "page-02", "page-03"), script, "page-02");
  expect(out?.pages.map((p) => p.id)).toEqual(["cover", "page-01", "page-03", "back"]);
  expect(out?.script.pages.map((p) => p.summary)).toEqual(["one", "three"]);
  expect(out?.removed.id).toBe("page-02");
});

test("the covers cannot be removed", () => {
  const script = { pages: [{ summary: "one", panels: [] }] } as unknown as ComicScript;
  expect(withoutPage(book("page-01"), script, "cover")).toBeNull();
  expect(withoutPage(book("page-01"), script, "back")).toBeNull();
  expect(withoutPage(book("page-01"), script, "page-05")).toBeNull();
});
