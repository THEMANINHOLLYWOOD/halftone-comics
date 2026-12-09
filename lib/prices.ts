// What a model call costs, from the makers' list prices. No storage and no
// secrets, so the studio can price a page too (see ./costs.ts for the log).

import { getArtist } from "./artists";
import type { ComicPage } from "./types";

export interface Usage {
  inTokens?: number;
  outTokens?: number;
}

interface Price {
  /** US dollars per million input tokens. */
  input: number;
  /** US dollars per million output tokens (thinking included). */
  output: number;
  /** A flat price per image made, where the maker prices pictures that way. */
  perImage?: number;
  /** What a typical call costs when no usage was reported. */
  typical: number;
  /** Added per reference image when no usage was reported. */
  perRef?: number;
}

/** List prices, December 2026. Estimates for comparing comics, not a bill. */
export const PRICES: Record<string, Price> = {
  // OpenAI: image output $30/M, image input $8/M. A 1024x1536 sheet at auto quality is about $0.07.
  "openai/gpt-image-2.6-sunburst": { input: 8, output: 30, typical: 0.07, perRef: 0.012 },
  // Google: $0.0504 a 2K image, input $1.50/M.
  "google/gemini-nano-banana-3": { input: 1.5, output: 0, perImage: 0.0504, typical: 0.0504, perRef: 0.002 },
  // Script and research models.
  "google/gemini-4-hydrogen": { input: 2, output: 12, typical: 0.03 },
  "google/gemini-3.6-flash": { input: 0.5, output: 3, typical: 0.008 },
  "google/gemini-3.5-flash-lite": { input: 0.1, output: 0.4, typical: 0.001 },
};

/** A plain Gemini model name ("gemini-3.6-flash") as the "maker/model" id prices use. */
export function modelId(model: string): string {
  return model.includes("/") ? model : `google/${model}`;
}

function priceOf(model: string): Price {
  const id = modelId(model);
  const known = PRICES[id];
  if (known) return known;
  // Anything else: the artist list's own rough price ("~$0.05", "~$0.05–0.20" → the low end).
  const listed = Number(getArtist(id).price.match(/\d+(?:\.\d+)?/)?.[0]);
  return { input: 0, output: 0, typical: Number.isFinite(listed) ? listed : 0.05 };
}

/** What one call cost, from the usage the API reported when it did. */
export function priceCall(model: string, usage: Usage | undefined, refs = 0): { usd: number; measured: boolean } {
  const price = priceOf(model);
  const has = !!usage && (typeof usage.inTokens === "number" || typeof usage.outTokens === "number");
  if (!has) return { usd: round(price.typical + refs * (price.perRef ?? 0)), measured: false };
  const usd = ((usage!.inTokens ?? 0) * price.input + (usage!.outTokens ?? 0) * price.output) / 1e6 + (price.perImage ?? 0);
  return { usd: round(usd), measured: true };
}

export function round(usd: number): number {
  return Math.round(usd * 1e5) / 1e5;
}

/**
 * What drawing this page has cost so far: what was counted as it was drawn,
 * or, for a page drawn before pages carried their cost, the model's typical
 * price for each drawing (`estimated`). Nothing for a page not yet drawn.
 */
export function pageCost(page: Pick<ComicPage, "cost" | "rev" | "artist" | "status">): { usd: number; estimated: boolean } | null {
  if (typeof page.cost === "number" && page.cost > 0) return { usd: page.cost, estimated: false };
  if (page.status !== "ready" || !page.artist) return null;
  return { usd: round(priceOf(page.artist).typical * Math.max(page.rev ?? 1, 1)), estimated: true };
}

/** A small price, the way the page tag shows it: "$0.07", "4¢" never, "<$0.01" for crumbs. */
export function formatUsd(usd: number): string {
  if (usd < 0.005) return "<$0.01";
  return `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(0)}`;
}

/** Add a call to what a page has cost, keeping the figure tidy. */
export function addCost(sofar: number | undefined, usd: number): number {
  return round((sofar ?? 0) + usd);
}
