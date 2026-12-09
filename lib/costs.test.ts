import { expect, test } from "vitest";
import { estimateFromRecord, modelId, priceCall, summarize, type CostEntry } from "./costs";
import type { Comic } from "./types";

test("a call is priced from the tokens its API reported", () => {
  // OpenAI: $8/M in, $30/M out.
  expect(priceCall("openai/gpt-image-2.6-sunburst", { inTokens: 1000, outTokens: 2000 })).toEqual({ usd: 0.068, measured: true });
  // Google prices a picture flat, plus what went in.
  expect(priceCall("google/gemini-nano-banana-3", { inTokens: 2000, outTokens: 1290 })).toEqual({ usd: 0.0534, measured: true });
  // Script models come as bare Gemini names.
  expect(modelId("gemini-3.6-flash")).toBe("google/gemini-3.6-flash");
  expect(priceCall("gemini-3.6-flash", { inTokens: 10_000, outTokens: 1000 })).toEqual({ usd: 0.008, measured: true });
});

test("a call with no usage reported is priced as a typical one, and says so", () => {
  expect(priceCall("openai/gpt-image-2.6-sunburst", undefined, 2)).toEqual({ usd: 0.094, measured: false });
  expect(priceCall("google/gemini-nano-banana-3", {})).toEqual({ usd: 0.0504, measured: false });
  // A model off the price list falls back to the artist list's own rough price.
  expect(priceCall("bfl/flux-3-image-klein", undefined)).toEqual({ usd: 0.01, measured: false });
});

const comic: Comic = {
  id: "20261209-test-abcd",
  title: "Test",
  era: "golden",
  collection: "new",
  createdAt: "2026-12-09T00:00:00.000Z",
  status: "ready",
  artist: "google/gemini-nano-banana-3",
  script: { title: "Test" } as Comic["script"],
  pages: [
    { id: "cover", kind: "cover", status: "ready", rev: 1, artist: "google/gemini-nano-banana-3" },
    { id: "page-01", kind: "page", status: "ready", rev: 3, artist: "openai/gpt-image-2.6-sunburst" },
    { id: "back", kind: "back", status: "ready", rev: 1 },
  ] as Comic["pages"],
  share: { status: "ready", rev: 1, artist: "google/gemini-nano-banana-3" },
};

test("an older comic is estimated from its record: each sheet as often as it was drawn, the poster and a script", () => {
  const entries = estimateFromRecord(comic);
  expect(entries.filter((e) => e.kind === "sheet").map((e) => e.page)).toEqual(["cover", "page-01", "page-01", "page-01", "back"]);
  expect(entries.filter((e) => e.kind === "poster")).toHaveLength(1);
  expect(entries.filter((e) => e.kind === "script")).toHaveLength(1);
  expect(entries.every((e) => !e.measured)).toBe(true);
});

test("a comic's calls roll up per image, per page and per comic, the dearest sheet first", () => {
  const sum = summarize(comic, estimateFromRecord(comic), "estimated");
  expect(sum.images).toBe(6);
  expect(sum.byPage[0]).toMatchObject({ page: "page-01", draws: 3, usd: 0.21 });
  expect(sum.usd).toBeCloseTo(0.0504 * 3 + 0.07 * 3 + 0.03, 4);
  expect(sum.perPage).toBeCloseTo(sum.usd / 3, 4);
  expect(sum.perImage).toBeCloseTo(sum.imagesUsd / 6, 4);
  expect(sum.wordsUsd).toBe(0.03);
  expect(sum.source).toBe("estimated");
  const logged: CostEntry[] = [{ at: "", kind: "sheet", model: "openai/gpt-image-2.6-sunburst", page: "cover", usd: 0.1, measured: true }];
  expect(summarize(comic, logged, "logged")).toMatchObject({ measured: 1, calls: 1, usd: 0.1, source: "logged" });
});
