import { expect, test } from "vitest";
import { sendRate } from "./budget";
import { fightOutcome, fightSender, glowOf, HEROES, heroBy, knockback, NEAR_WORLD, REACH_WORLD, rivalry, tugRoll, type HeroType } from "./heroes";
import { Track } from "./interp";

const hero = (type: HeroType) => HEROES.find((h) => h.type === type)!.id;

test("send rate: nothing alone, then a shared budget", () => {
  expect(sendRate(1)).toBe(0);
  expect(sendRate(2)).toBe(12);
  expect(sendRate(4)).toBe(6);
  expect(sendRate(21)).toBe(2);
});

test("fights: the wheel decides, ties go to the roll", () => {
  expect(fightOutcome(hero("speed"), hero("power"), 0.9)).toBe("a");
  expect(fightOutcome(hero("power"), hero("speed"), 0.9)).toBe("b");
  expect(fightOutcome(hero("speed"), hero("magic"), 0.2)).toBe("a");
  expect(fightOutcome(hero("speed"), hero("magic"), 0.8)).toBe("b");
  expect(fightOutcome(hero("tech"), hero("tech"), 0.1)).toBe("a");
});

test("only one of the two heroes announces a fight", () => {
  expect(fightSender("s1", "s2")).toBe(true);
  expect(fightSender("s2", "s1")).toBe(false);
});

test("tracks glide between samples and go stale", () => {
  const t = new Track();
  t.push(0, 0, 1000);
  t.push(10, 0, 1100);
  expect(t.at(1170)!.x).toBeCloseTo(5, 0);
  expect(t.stale(6000)).toBe(false);
  expect(t.stale(6200)).toBe(true);
});

test("nineteen heroes across the eight types, every one original and found by id", () => {
  expect(HEROES).toHaveLength(19);
  expect(new Set(HEROES.map((h) => h.id)).size).toBe(19);
  expect(new Set(HEROES.map((h) => h.name)).size).toBe(19);
  expect(new Set(HEROES.map((h) => h.type)).size).toBe(8);
  expect(heroBy("volt").name).toBe("Volt");
  expect(heroBy("tether").name).toBe("Tether");
  expect(heroBy("kunai").name).toBe("Kunai");
  expect(heroBy("nobody").id).toBe(HEROES[0].id);
});

test("every hero has a signature power of their own", () => {
  expect(new Set(HEROES.map((h) => h.power)).size).toBe(19);
  expect(heroBy("brick").power).toBe("rip");
  expect(heroBy("splash").power).toBe("strike");
  expect(heroBy("thunderhead").power).toBe("hammer");
});

test("every hero's lines read on the page: a HUD colour that is not near-white", () => {
  for (const h of HEROES) {
    const hex = glowOf(h).replace("#", "");
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeLessThan(0.85);
  }
});

test("rivalry: nothing far apart, rising to full as heroes touch", () => {
  expect(rivalry(NEAR_WORLD + 0.01)).toBe(0);
  expect(rivalry(REACH_WORLD)).toBe(1);
  expect(rivalry(0)).toBe(1);
  const mid = rivalry((NEAR_WORLD + REACH_WORLD) / 2);
  expect(mid).toBeGreaterThan(0);
  expect(mid).toBeLessThan(1);
});

test("a knockback throws the loser away from the winner", () => {
  const k = knockback({ x: 0, y: 0 }, { x: 10, y: 0 }, 70);
  expect(k.x).toBeCloseTo(70);
  expect(k.y).toBeCloseTo(0);
  // On top of each other, it still throws them somewhere.
  const same = knockback({ x: 5, y: 5 }, { x: 5, y: 5 }, 70);
  expect(Math.hypot(same.x, same.y)).toBeCloseTo(70);
});

test("a tug over a page has one winner, the same on both screens", () => {
  const r = tugRoll("s-a", "s-b", 2);
  expect(r).toBeGreaterThanOrEqual(0);
  expect(r).toBeLessThan(1);
  expect(tugRoll("s-b", "s-a", 2)).toBe(r);
  expect(tugRoll("s-a", "s-b", 3)).not.toBe(r);
});

test("a reset track forgets where it was, so a new view never glides from the old one", () => {
  const t = new Track();
  t.push(0, 0, 0);
  t.push(10, 10, 100);
  t.reset();
  t.push(50, 50, 200);
  expect(t.at(400)).toEqual({ x: 50, y: 50 });
});
