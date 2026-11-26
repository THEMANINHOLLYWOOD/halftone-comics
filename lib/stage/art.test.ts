import { expect, test } from "vitest";
import { samePicture } from "./art";

test("the same page at another size is the same picture (no flash back to paper)", () => {
  expect(samePicture("img:/api/files/comics/a/cover.r1.w640.jpg", "img:/api/files/comics/a/cover.r1.w1280.jpg")).toBe(true);
  expect(samePicture("img:https://x/b.r2.w320.webp?v=1", "img:https://x/b.r2.w1280.webp")).toBe(true);
});

test("a different page, or a redraw, is a different picture", () => {
  expect(samePicture("img:/api/files/comics/a/cover.r1.w640.jpg", "img:/api/files/comics/a/back.r1.w640.jpg")).toBe(false);
  expect(samePicture("img:/api/files/comics/a/cover.r1.w640.jpg", "img:/api/files/comics/a/cover.r2.w640.jpg")).toBe(false);
  expect(samePicture("paper:x", "img:/api/files/comics/a/cover.r1.w640.jpg")).toBe(false);
});
