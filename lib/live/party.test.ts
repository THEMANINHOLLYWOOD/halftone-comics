import { expect, test } from "vitest";
import { keepPeer, KEEP_MS, sameParty } from "./party";

test("screens are linked only between people in the same party", () => {
  expect(sameParty("g1", "g1")).toBe(true);
  expect(sameParty("g1", "g2")).toBe(false);
  // On your own: nobody's view is yours, not even someone else on their own.
  expect(sameParty("", "")).toBe(false);
  expect(sameParty("", "g1")).toBe(false);
  // Older tabs say nothing about a party.
  expect(sameParty("g1", undefined)).toBe(false);
});

test("someone is still here while the room lists them, or we heard from them a moment ago", () => {
  expect(keepPeer(true, 0, 60_000)).toBe(true);
  // New: we heard them before the room's list caught up.
  expect(keepPeer(false, 10_000, 10_500)).toBe(true);
  expect(keepPeer(false, 10_000, 10_000 + KEEP_MS - 1)).toBe(true);
  // Gone from the list and quiet: they left.
  expect(keepPeer(false, 10_000, 10_000 + KEEP_MS + 1)).toBe(false);
  expect(keepPeer(false, 0, 500)).toBe(false);
});
