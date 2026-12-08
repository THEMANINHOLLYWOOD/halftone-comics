import { expect, test } from "vitest";
import { fightOutcome, forgedKey, HEROES, heroBy, isHeroKey } from "./heroes";

const seeds = Array.from({ length: 200 }, (_, i) => `20261208-a-comic-${i}-q${(i * 7919) % 97}`);

test("a hero forged for a comic is the same on every screen", () => {
  const a = heroBy(forgedKey("20261208-night-bakery-k3x9"));
  const b = heroBy(forgedKey("20261208-night-bakery-k3x9"));
  expect(a).toEqual(b);
  expect(a.key).toBe("x:20261208-night-bakery-k3x9");
});

test("a forged hero wears one hero's armour and fires another's power, under a name of its own", () => {
  const baseIds = HEROES.map((h) => h.id);
  const baseNames = new Set(HEROES.map((h) => h.name));
  for (const seed of seeds) {
    const h = heroBy(forgedKey(seed));
    expect(baseIds).toContain(h.id);
    expect(baseIds).toContain(h.fx);
    expect(h.fx).not.toBe(h.id);
    expect(h.power).toBe(heroBy(h.fx).power);
    expect(baseNames.has(h.name)).toBe(false);
    expect(h.ink).toMatch(/^#[0-9a-f]{6}$/);
    expect(h.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(h.sfx.endsWith("!")).toBe(true);
    expect(h.move.length).toBeGreaterThan(4);
  }
});

test("forged heroes are told apart: by name, colour and what they do", () => {
  const made = seeds.map((seed) => heroBy(forgedKey(seed)));
  expect(new Set(made.map((h) => h.name)).size).toBeGreaterThan(150);
  expect(new Set(made.map((h) => `${h.name}|${h.ink}|${h.id}|${h.fx}|${h.type}`)).size).toBe(200);
  expect(new Set(made.map((h) => h.type)).size).toBe(8);
});

test("base heroes are their own armour and power", () => {
  for (const h of HEROES) {
    expect(h.key).toBe(h.id);
    expect(h.fx).toBe(h.id);
  }
});

test("only base ids and forged keys count as heroes; anything else is dealt the first hero", () => {
  expect(isHeroKey("volt")).toBe(true);
  expect(isHeroKey("x:20261208-night-bakery-k3x9")).toBe(true);
  expect(isHeroKey("x:")).toBe(false);
  expect(isHeroKey("x:<script>")).toBe(false);
  expect(isHeroKey("nobody")).toBe(false);
  expect(isHeroKey(7)).toBe(false);
  expect(heroBy("x:").id).toBe(HEROES[0].id);
  // A seed is tidied into a key: lower case, nothing but letters, digits and dashes.
  expect(forgedKey("My Comic #1")).toBe("x:mycomic1");
});

test("forged heroes scrap by their own type", () => {
  const made = seeds.map((seed) => heroBy(forgedKey(seed)));
  const speed = made.find((h) => h.type === "speed")!;
  const power = made.find((h) => h.type === "power")!;
  expect(fightOutcome(speed.key, power.key, 0.9)).toBe("a");
  expect(fightOutcome(power.key, speed.key, 0.9)).toBe("b");
  expect(fightOutcome(speed.key, "brick", 0.9)).toBe("a");
});
