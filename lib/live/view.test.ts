import { expect, test } from "vitest";
import { newer, sameView, type View } from "./view";

const base: View = { comic: "a", face: 0, reading: null, leaf: 0, leafFace: 0 };

test("a later change wins; at the same count, the higher session breaks the tie", () => {
  expect(newer({ v: 3, s: "a" }, { v: 2, s: "z" })).toBe(true);
  expect(newer({ v: 2, s: "z" }, { v: 3, s: "a" })).toBe(false);
  expect(newer({ v: 3, s: "b" }, { v: 3, s: "a" })).toBe(true);
  expect(newer({ v: 3, s: "a" }, { v: 3, s: "b" })).toBe(false);
  expect(newer({ v: 3, s: "a" }, { v: 3, s: "a" })).toBe(false);
});

test("views are the same when everything anyone would see is the same", () => {
  expect(sameView(base, { ...base })).toBe(true);
  expect(sameView(base, { ...base, face: 1 })).toBe(false);
  expect(sameView(base, { ...base, reading: "a" })).toBe(false);
  expect(sameView(base, { ...base, leaf: 2 })).toBe(false);
  expect(sameView(base, { ...base, leafFace: 1 })).toBe(false);
  expect(sameView(base, { ...base, comic: "b" })).toBe(false);
});
