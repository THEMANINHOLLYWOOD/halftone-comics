import { expect, test } from "vitest";
import { ripsThrough, tearFromDrag, tearPose } from "./seal";

test("pulling down tears the bag further, in step with the pull", () => {
  expect(tearFromDrag(0, 0, 500)).toBe(0);
  const some = tearFromDrag(0, 100, 500);
  expect(some).toBeGreaterThan(0);
  expect(tearFromDrag(0, 200, 500)).toBeGreaterThan(some);
  expect(tearFromDrag(0, 5000, 500)).toBe(1);
});

test("a tear never closes up again: pulling back up leaves it where it got to", () => {
  expect(tearFromDrag(0.4, -200, 500)).toBe(0.4);
  expect(tearFromDrag(0.4, 50, 500)).toBeGreaterThan(0.4);
});

test("let go past about halfway and it rips the rest of the way", () => {
  expect(ripsThrough(0.2)).toBe(false);
  expect(ripsThrough(0.6)).toBe(true);
});

test("the tape splits and the flap pops as the tear starts; the halves fade as they swing open", () => {
  expect(tearPose(0, 0)).toEqual({ tapeSplit: 0, flap: 0, fade: 0 });
  const started = tearPose(0.15, 0);
  expect(started.tapeSplit).toBe(1);
  expect(started.flap).toBeGreaterThan(0);
  expect(started.fade).toBe(0);
  expect(tearPose(1, 1).fade).toBe(1);
  for (const [t, o] of [[-1, -1], [2, 2]]) for (const v of Object.values(tearPose(t, o))) {
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  }
});
