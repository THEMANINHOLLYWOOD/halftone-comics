import { expect, test } from "vitest";
import { comicOf, isMade, isOpened, keyFor, markMade, markOpened, rememberKey } from "./local";

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

test("opened and made comics are remembered per id", () => {
  const store = memory();
  expect(isOpened("a", store)).toBe(false);
  markOpened("a", store);
  expect(isOpened("a", store)).toBe(true);
  expect(isOpened("b", store)).toBe(false);
  markMade("c", store);
  expect(isMade("c", store)).toBe(true);
});

test("local memory survives a throwing store", () => {
  const broken = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
  expect(isOpened("a", broken)).toBe(false);
  expect(() => markOpened("a", broken)).not.toThrow();
});

test("a maker's key is remembered for its comic and for no other", () => {
  const store = memory();
  expect(keyFor("a", store)).toBe("");
  rememberKey("a", "key-a", store);
  rememberKey("b", "key-b", store);
  expect(keyFor("a", store)).toBe("key-a");
  expect(keyFor("b", store)).toBe("key-b");
  expect(keyFor("c", store)).toBe("");
  // An empty key is not a key.
  rememberKey("d", "", store);
  expect(keyFor("d", store)).toBe("");
});

test("maker keys survive a broken or tampered store", () => {
  const broken = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
  expect(keyFor("a", broken)).toBe("");
  expect(() => rememberKey("a", "k", broken)).not.toThrow();
  const odd = memory();
  odd.setItem("comics-keys", JSON.stringify(["not", "a", "map"]));
  expect(keyFor("a", odd)).toBe("");
  odd.setItem("comics-keys", JSON.stringify({ a: 7, b: "fine" }));
  expect(keyFor("a", odd)).toBe("");
  expect(keyFor("b", odd)).toBe("fine");
});

test("the comic a request is about is read from its address", () => {
  expect(comicOf("/api/comics/20261208-night-shift-ab12/pages/page-01")).toBe("20261208-night-shift-ab12");
  expect(comicOf("/api/comics/20261208-night-shift-ab12")).toBe("20261208-night-shift-ab12");
  expect(comicOf("/api/comics/20261208-night-shift-ab12/lock?x=1")).toBe("20261208-night-shift-ab12");
  expect(comicOf("/api/comics")).toBe("");
  expect(comicOf("/api/generate")).toBe("");
});
