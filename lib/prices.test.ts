import { expect, test } from "vitest";
import { addCost, formatUsd, pageCost } from "./prices";

test("a page shows what it cost when that was counted, or an estimate per drawing when not", () => {
  expect(pageCost({ status: "ready", cost: 0.0731, artist: "openai/gpt-image-2.6-sunburst" })).toEqual({ usd: 0.0731, estimated: false });
  expect(pageCost({ status: "ready", rev: 2, artist: "google/gemini-nano-banana-3" })).toEqual({ usd: 0.1008, estimated: true });
  expect(pageCost({ status: "pending" })).toBeNull();
});

test("costs read small and tidy", () => {
  expect(formatUsd(0.0731)).toBe("$0.07");
  expect(formatUsd(0.001)).toBe("<$0.01");
  expect(addCost(0.07, 0.0504)).toBe(0.1204);
});
