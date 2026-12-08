import { expect, test } from "vitest";
import { keyMatches, makerHash, newMakerKey } from "./maker";

test("every maker key is long, URL-safe and different", () => {
  const keys = new Set(Array.from({ length: 50 }, () => newMakerKey()));
  expect(keys.size).toBe(50);
  for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9_-]{32}$/);
});

test("only the key that was issued matches its stored hash", () => {
  const key = newMakerKey();
  const hash = makerHash(key);
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(hash).not.toContain(key);
  expect(keyMatches(hash, key)).toBe(true);
  expect(keyMatches(hash, newMakerKey())).toBe(false);
  expect(keyMatches(hash, `${key}x`)).toBe(false);
});

test("no key, or no record of one, never matches", () => {
  const key = newMakerKey();
  expect(keyMatches(makerHash(key), "")).toBe(false);
  expect(keyMatches(makerHash(key), null)).toBe(false);
  expect(keyMatches(makerHash(key), undefined)).toBe(false);
  // A comic made before keys existed has no hash: nobody's key opens it.
  expect(keyMatches(undefined, key)).toBe(false);
  expect(keyMatches("", key)).toBe(false);
  expect(keyMatches("not-a-hash", key)).toBe(false);
  // An empty key must not match the hash of an empty string.
  expect(keyMatches(makerHash(""), "")).toBe(false);
});
