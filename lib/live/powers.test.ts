import { expect, test } from "vitest";
import { hardStop, latchPoint, pickTarget, RANGE, shotMs } from "./powers";

const box = (x: number, y: number, w = 40, h = 40) => ({ x, y, w, h });

test("aiming picks the nearest control in range", () => {
  const t = pickTarget({ x: 0, y: 0 }, [], [box(200, 0), box(60, 0), box(-500, 0)]);
  expect(t).toEqual({ kind: "control", index: 1, x: 80, y: 20 });
});

test("another hero in range is a better target than any control", () => {
  const t = pickTarget({ x: 0, y: 0 }, [{ id: "p1", x: 150, y: 0 }], [box(30, 0)]);
  expect(t).toEqual({ kind: "peer", index: 0, x: 150, y: 0 });
});

test("nothing in range, nothing to aim at", () => {
  expect(pickTarget({ x: 0, y: 0 }, [{ id: "p1", x: RANGE + 50, y: 0 }], [box(RANGE + 20, RANGE)])).toBeNull();
});

test("a hard stop is a fast move ending suddenly", () => {
  expect(hardStop(2, 0.05)).toBe(true);
  expect(hardStop(0.6, 0.05)).toBe(false);
  expect(hardStop(2, 0.8)).toBe(false);
});

test("shots take longer to land the further they go, within limits", () => {
  expect(shotMs(10)).toBe(120);
  expect(shotMs(300)).toBeGreaterThan(shotMs(150));
  expect(shotMs(5000)).toBe(340);
});

test("a vine latches on to a control up ahead, or to a point above-ahead", () => {
  const ahead = latchPoint({ x: 100, y: 300 }, { x: 1, y: 0 }, [{ x: 220, y: 180 }, { x: 0, y: 180 }], 1000, 800);
  expect(ahead).toEqual({ x: 220, y: 180 });
  const open = latchPoint({ x: 100, y: 300 }, { x: 1, y: 0 }, [], 1000, 800);
  expect(open.y).toBeLessThan(300);
  expect(open.x).toBeGreaterThan(100);
  // Never off the top of the screen.
  expect(latchPoint({ x: 100, y: 20 }, { x: 0, y: -1 }, [], 1000, 800).y).toBeGreaterThanOrEqual(8);
});
