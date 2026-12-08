import { expect, test } from "vitest";
import { getArtist, HOUSES } from "./artists";
import { currentNews, isSeen, markSeen, NEWS } from "./news";

const both = { openai: true, gemini: true };
const launch = new Date("2026-12-08T20:00:00Z");

function memory() {
  const kept = new Map<string, string>();
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
}

test("Google's new model is news where Google can draw, and only while it is new", () => {
  expect(currentNews(launch, both)?.id).toBe("nano-banana-3");
  // A server with no Google key cannot draw with it: nothing to announce there.
  expect(currentNews(launch, { openai: true, gemini: false })).toBeNull();
  // Still news on its last day, not the day after.
  expect(currentNews(new Date("2027-01-08T23:00:00Z"), both)?.id).toBe("nano-banana-3");
  expect(currentNews(new Date("2027-01-09T00:00:01Z"), both)).toBeNull();
});

test("the news names the model Google's house really draws with, and its button opens that house", () => {
  const news = currentNews(launch, both)!;
  const google = HOUSES.find((h) => h.key === "google")!;
  expect(news.by).toBe("google");
  expect(news.title).toBe(getArtist(google.artist).name);
  // Short enough for a slip: a name, one sentence, one button that says what it does.
  expect(news.line.length).toBeLessThanOrEqual(70);
  expect(news.action).toBe("Make a comic with it");
});

test("every piece of news has an end, and no two share a name", () => {
  for (const item of NEWS) expect(Number.isNaN(Date.parse(`${item.until}T23:59:59Z`)), item.id).toBe(false);
  expect(new Set(NEWS.map((n) => n.id)).size).toBe(NEWS.length);
});

test("news is said once on a device, each piece on its own", () => {
  const store = memory();
  expect(isSeen("nano-banana-3", store)).toBe(false);
  markSeen("nano-banana-3", store);
  expect(isSeen("nano-banana-3", store)).toBe(true);
  expect(isSeen("something-later", store)).toBe(false);
  markSeen("something-later", store);
  expect(isSeen("nano-banana-3", store)).toBe(true);
  expect(isSeen("something-later", store)).toBe(true);
});

test("a browser that remembers nothing (private browsing, a full store) just is not remembered", () => {
  const broken = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("full");
    },
  };
  expect(isSeen("nano-banana-3", broken)).toBe(false);
  expect(() => markSeen("nano-banana-3", broken)).not.toThrow();
  expect(isSeen("nano-banana-3", null)).toBe(false);
  expect(() => markSeen("nano-banana-3", null)).not.toThrow();
});
