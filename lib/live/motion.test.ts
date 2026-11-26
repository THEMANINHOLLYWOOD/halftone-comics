import { expect, test } from "vitest";
import { bank, boost, glide, kickAt, trail } from "./motion";

test("moving right banks the arrow clockwise, left the other way, within limits", () => {
  expect(bank(0)).toBe(0);
  expect(bank(0.5)).toBeGreaterThan(0);
  expect(bank(-0.5)).toBeLessThan(0);
  expect(bank(50)).toBe(16);
  expect(bank(-50)).toBe(-16);
});

test("boost grows with speed and tops out at 1", () => {
  expect(boost(0)).toBe(0);
  expect(boost(1)).toBeGreaterThan(0);
  expect(boost(1)).toBeLessThan(1);
  expect(boost(40)).toBe(1);
});

test("the trail points away from where the cursor is going", () => {
  const t = trail(2, 0);
  expect(t.x).toBeLessThan(0);
  expect(t.y).toBeCloseTo(0);
  const still = trail(0, 0);
  expect(still.x).toBe(0);
  expect(still.y).toBe(0);
  // Never longer than 1, however fast.
  const fast = trail(30, 40);
  expect(Math.hypot(fast.x, fast.y)).toBeLessThanOrEqual(1.0001);
});

test("glide eases a value toward a target, more per longer frame", () => {
  expect(glide(0, 10, 0)).toBe(0);
  const short = glide(0, 10, 8);
  const long = glide(0, 10, 32);
  expect(short).toBeGreaterThan(0);
  expect(long).toBeGreaterThan(short);
  expect(long).toBeLessThan(10);
});

test("a knocked cursor flies out fast, then drifts back to its spot", () => {
  const hit = { kick: { x: 80, y: 0 }, at: 1000, until: 2000 };
  expect(kickAt(hit, 1000).x).toBeCloseTo(0);
  expect(kickAt(hit, 1140).x).toBeCloseTo(80);
  const drifting = kickAt(hit, 1500).x;
  expect(drifting).toBeGreaterThan(0);
  expect(drifting).toBeLessThan(80);
  expect(kickAt(hit, 2000).x).toBe(0);
  expect(kickAt(undefined, 1500)).toEqual({ x: 0, y: 0 });
});
