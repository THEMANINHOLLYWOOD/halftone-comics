import { expect, test } from "vitest";
import { cleanName, earnHero, NAME_MAX, readIdentity, writeIdentity } from "./identity";

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

test("a name is kept short, on one line, and free of anything invisible", () => {
  expect(cleanName("  Andres  ")).toBe("Andres");
  expect(cleanName("a\n\tb   c")).toBe("a b c");
  expect(cleanName("x\u0000\u200b\u202ey")).toBe("xy");
  expect(cleanName("A very long name that goes on")).toHaveLength(NAME_MAX);
  expect(cleanName(42)).toBe("");
  expect(cleanName(undefined)).toBe("");
  // Counted in characters, not code units: an emoji is not cut in half.
  expect(cleanName("😀".repeat(20))).toBe("😀".repeat(NAME_MAX));
});

test("nothing remembered: no name, no chosen cursor, none earned", () => {
  expect(readIdentity(memory())).toEqual({ name: "", hero: null, earned: [] });
  expect(readIdentity(null)).toEqual({ name: "", hero: null, earned: [] });
});

test("a name and a chosen cursor are remembered on this device", () => {
  const store = memory();
  writeIdentity({ name: "  Dylan " }, store);
  writeIdentity({ hero: "gale" }, store);
  expect(readIdentity(store)).toEqual({ name: "Dylan", hero: "gale", earned: [] });
});

test("a cursor that is not a hero is not remembered", () => {
  const store = memory();
  writeIdentity({ hero: "x:<nope>" }, store);
  expect(readIdentity(store).hero).toBe(null);
  store.setItem("comics-me", JSON.stringify({ name: 5, hero: "nobody", earned: ["x:ok-1", "volt", 3, "x:"] }));
  expect(readIdentity(store)).toEqual({ name: "", hero: null, earned: ["x:ok-1"] });
});

test("making a comic earns its cursor, puts it on, and keeps the ones earned before", () => {
  const store = memory();
  const first = earnHero("20261208-one-a1", store);
  expect(first).toBe("x:20261208-one-a1");
  const second = earnHero("20261208-two-b2", store);
  expect(readIdentity(store)).toEqual({ name: "", hero: second, earned: [second, first] });
  // Earning the same one again does not list it twice.
  earnHero("20261208-one-a1", store);
  expect(readIdentity(store).earned).toEqual([first, second]);
});

test("a broken or full store just means nothing is remembered", () => {
  const broken = { getItem: () => "{not json", setItem: () => { throw new Error("full"); } };
  expect(readIdentity(broken)).toEqual({ name: "", hero: null, earned: [] });
  expect(() => writeIdentity({ name: "x" }, broken)).not.toThrow();
});
