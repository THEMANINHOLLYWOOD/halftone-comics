import { expect, test } from "vitest";
import { Trailing } from "./throttle";

function rig() {
  let now = 0;
  const sent: number[] = [];
  const timers: { at: number; fn: () => void }[] = [];
  const t = new Trailing<number>(
    (v) => sent.push(v),
    () => now,
    (fn, ms) => timers.push({ at: now + ms, fn }),
  );
  const advance = (ms: number) => {
    now += ms;
    const due = timers.filter((x) => x.at <= now);
    for (const timer of due) timers.splice(timers.indexOf(timer), 1);
    for (const timer of due) timer.fn();
  };
  return { t, sent, timers, advance, at: () => now };
}

test("the first value goes at once", () => {
  const { t, sent } = rig();
  t.push(1, 100);
  expect(sent).toEqual([1]);
});

test("values inside the interval wait, and only the latest is sent", () => {
  const { t, sent, advance } = rig();
  t.push(1, 100);
  advance(20);
  t.push(2, 100);
  advance(20);
  t.push(3, 100);
  expect(sent).toEqual([1]);
  advance(60);
  expect(sent).toEqual([1, 3]);
});

test("where it stops is always sent, even if nothing follows", () => {
  const { t, sent, advance } = rig();
  t.push(1, 100);
  advance(10);
  t.push(9, 100);
  advance(500);
  expect(sent).toEqual([1, 9]);
});
