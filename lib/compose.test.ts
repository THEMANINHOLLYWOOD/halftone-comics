import { expect, test } from "vitest";
import {
  addPage,
  boardTouched,
  buildRequest,
  canStart,
  forgetPhoto,
  movePage,
  newBoard,
  placePhoto,
  removePage,
  setNote,
  unplacePhoto,
  type Draft,
} from "./compose";

function keys() {
  let n = 0;
  return () => `k${(n += 1)}`;
}
const upload = (name: string) => ({ ref: `uploads/${name}`, name, mime: "image/jpeg", size: 1 });
const draft = (over: Partial<Draft> = {}): Draft => ({
  title: "",
  story: "",
  era: "newsstand",
  links: [],
  files: [],
  board: newBoard(keys()),
  ...over,
});

test("a new board is a cover, four pages and a back cover", () => {
  const board = newBoard(keys());
  expect(board.pages).toHaveLength(4);
  expect(boardTouched(board)).toBe(false);
});

test("one photo and a title asks for the default book, with no plan", () => {
  const request = buildRequest(draft({ title: "  Beach Day ", files: [{ key: "a", upload: upload("a.jpg") }] }));
  expect(request).toEqual({ prompt: "", title: "Beach Day", era: "newsstand", pages: 0, uploads: [upload("a.jpg")], links: [] });
});

test("placing a photo on a page sends the layout", () => {
  let board = newBoard(keys());
  board = placePhoto(board, board.pages[1].key, "b");
  board = placePhoto(board, board.cover.key, "a");
  board = setNote(board, board.back.key, " they wave ");
  expect(boardTouched(board)).toBe(true);
  const request = buildRequest(
    draft({ story: "A day out.", board, files: [{ key: "a", upload: upload("a.jpg") }, { key: "b", upload: upload("b.jpg") }] }),
  );
  expect(request.pages).toBe(4);
  expect(request.plan).toEqual([
    { slot: "cover", photos: [0] },
    { slot: 2, photos: [1] },
    { slot: "back", note: "they wave", photos: [] },
  ]);
});

test("a photo still uploading, or one that failed, is left out of the layout", () => {
  let board = newBoard(keys());
  board = placePhoto(board, board.pages[0].key, "slow");
  board = placePhoto(board, board.pages[0].key, "b");
  const request = buildRequest(draft({ board, files: [{ key: "slow" }, { key: "b", upload: upload("b.jpg") }] }));
  expect(request.uploads).toEqual([upload("b.jpg")]);
  expect(request.plan).toEqual([{ slot: 1, photos: [0] }]);
});

test("changing how many pages there are is a choice, even with nothing on them", () => {
  const board = addPage(newBoard(keys()), "extra");
  expect(boardTouched(board)).toBe(true);
  const request = buildRequest(draft({ title: "Long one", board }));
  expect(request.pages).toBe(5);
  expect(request.plan).toBeUndefined();
});

test("a sheet holds three photos, each only once", () => {
  let board = newBoard(keys());
  const slot = board.pages[0].key;
  for (const photo of ["a", "a", "b", "c", "d"]) board = placePhoto(board, slot, photo);
  expect(board.pages[0].photos).toEqual(["a", "b", "c"]);
  board = unplacePhoto(board, slot, "b");
  expect(board.pages[0].photos).toEqual(["a", "c"]);
});

test("removing a file takes it off every sheet", () => {
  let board = newBoard(keys());
  board = placePhoto(board, board.cover.key, "a");
  board = placePhoto(board, board.pages[2].key, "a");
  board = forgetPhoto(board, "a");
  expect(boardTouched(board)).toBe(false);
});

test("pages can be added up to twelve, removed down to one, and moved", () => {
  let board = newBoard(keys());
  for (let i = 0; i < 20; i += 1) board = addPage(board, `p${i}`);
  expect(board.pages).toHaveLength(12);
  for (const page of [...board.pages]) board = removePage(board, page.key);
  expect(board.pages).toHaveLength(1);

  board = newBoard(keys());
  const [first, second] = board.pages;
  board = movePage(board, first.key, 1);
  expect(board.pages.slice(0, 2).map((p) => p.key)).toEqual([second.key, first.key]);
  board = movePage(board, second.key, -1);
  expect(board.pages[0].key).toBe(second.key);
});

test("a comic can start from any one thing, but not while files are still going up", () => {
  const empty = draft();
  expect(canStart(empty, false)).toBe(false);
  expect(canStart({ ...empty, title: "A" }, false)).toBe(true);
  expect(canStart({ ...empty, story: "B" }, false)).toBe(true);
  expect(canStart({ ...empty, links: ["https://example.com"] }, false)).toBe(true);
  expect(canStart({ ...empty, files: [{ key: "a", upload: upload("a.jpg") }] }, false)).toBe(true);
  expect(canStart({ ...empty, files: [{ key: "a" }] }, false)).toBe(false);
  expect(canStart({ ...empty, title: "A" }, true)).toBe(false);
});
