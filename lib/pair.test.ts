import { expect, test } from "vitest";
import { areTwins, newPairId, orderTwins, sharedPages, twinOf } from "./pair";
import type { Comic } from "./types";

const base = (over: Partial<Comic>): Comic => ({
  id: "a",
  title: "BUT DID I KNOW HIM?",
  era: "newsstand",
  collection: "new",
  createdAt: "2026-12-09T15:05:55.468Z",
  status: "ready",
  artist: "google/gemini-nano-banana-3",
  sources: [{ kind: "image", name: "one.jpeg" }],
  pages: [
    { id: "cover", kind: "cover", status: "ready" },
    { id: "page-01", kind: "page", status: "ready" },
    { id: "back", kind: "back", status: "ready" },
  ],
  ...over,
});

const google = base({});
const openai = base({ id: "b", artist: "openai/gpt-image-2.6-sunburst", createdAt: "2026-12-09T15:05:56.645Z" });

test("two comics from the same material, made together by the two houses, are twins", () => {
  expect(areTwins(google, openai)).toBe(true);
  expect(twinOf(google, [google, openai])?.id).toBe("b");
});

test("a pair id decides when either has one", () => {
  expect(areTwins(base({ pair: "x1" }), base({ id: "b", pair: "x1", artist: "openai/gpt-image-2.6-sunburst" }))).toBe(true);
  expect(areTwins(base({ pair: "x1" }), openai)).toBe(false);
});

test("not twins: same house, made apart, other material, copies", () => {
  expect(areTwins(google, base({ id: "b" }))).toBe(false);
  expect(areTwins(google, { ...openai, createdAt: "2026-12-09T16:00:00.000Z" })).toBe(false);
  expect(areTwins(google, { ...openai, sources: [] })).toBe(false);
  expect(areTwins(google, { ...openai, copyOf: "z" })).toBe(false);
  expect(areTwins(google, google)).toBe(false);
});

test("twins come in a steady order, OpenAI's first", () => {
  expect(orderTwins(google, openai).map((c) => c.id)).toEqual(["b", "a"]);
  expect(sharedPages(google, { ...openai, pages: openai.pages.slice(0, 2) })).toEqual(["cover", "page-01"]);
});

test("pair ids are short and fit what the server accepts", () => {
  expect(newPairId()).toMatch(/^[a-z0-9]{8,32}$/);
});
