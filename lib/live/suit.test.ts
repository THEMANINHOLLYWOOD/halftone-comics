import { expect, test } from "vitest";
import { isSuitUpTap, SUIT_MS, SUIT_NAME_AT, SUIT_TAP_MS, suiting } from "./suit";

test("before suiting up, a tap on the comic is the suit-up", () => {
  expect(isSuitUpTap(null, 1000)).toBe(true);
});

test("the press that suited you up does not also fire a power", () => {
  // The press suits up on the way down; the comic hears the same tap on the way up.
  expect(isSuitUpTap(1000, 1000 + 120)).toBe(true);
  expect(isSuitUpTap(1000, 1000 + SUIT_TAP_MS - 1)).toBe(true);
});

test("once suited, later taps are powers", () => {
  expect(isSuitUpTap(1000, 1000 + SUIT_TAP_MS + 1)).toBe(false);
  expect(isSuitUpTap(1000, 60_000)).toBe(false);
});

test("a suit-up plays for a while, then is over", () => {
  expect(suiting(0, 500)).toBe(false);
  expect(suiting(1000, 1000)).toBe(true);
  expect(suiting(1000, 1000 + SUIT_MS - 1)).toBe(true);
  expect(suiting(1000, 1000 + SUIT_MS)).toBe(false);
  // Read by a clock that ticks a beat behind: the suit-up has started, not finished.
  expect(suiting(1000, 940)).toBe(true);
  // The name is lettered near the end, once the suit is on.
  expect(SUIT_NAME_AT).toBeGreaterThan(SUIT_MS / 2);
  expect(SUIT_NAME_AT).toBeLessThan(SUIT_MS);
});
