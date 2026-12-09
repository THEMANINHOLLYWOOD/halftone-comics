// Twins: two comics made in one go from the same material, one by each model,
// so they can be laid side by side and compared page by page. No storage
// here, so the studio and the server share it.

import { houseOf } from "./artists";
import type { Comic } from "./types";

/** Made within this long of each other, from the same material, they are one run. */
const TOGETHER_MS = 2 * 60_000;

/** A fresh pair id for a run drawn by both models. */
export function newPairId(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 16);
}

const sourcesKey = (comic: Comic) => (comic.sources ?? []).map((s) => `${s.kind}:${s.name}`).join("|");

/** Two comics are twins: the same pair id, or (for runs made before pairs had ids) the same material, made together, by the two houses. */
export function areTwins(a: Comic, b: Comic): boolean {
  if (a.id === b.id || a.collection !== "new" || b.collection !== "new") return false;
  if (a.pair || b.pair) return !!a.pair && a.pair === b.pair;
  if (a.copyOf || b.copyOf || a.mixOf || b.mixOf) return false;
  const houseA = houseOf(a.artist);
  const houseB = houseOf(b.artist);
  if (!houseA || !houseB || houseA === houseB) return false;
  if (a.title !== b.title || (a.prompt ?? "") !== (b.prompt ?? "") || sourcesKey(a) !== sourcesKey(b)) return false;
  return Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) <= TOGETHER_MS;
}

/** The comic made alongside this one, if there is one on the shelf. */
export function twinOf(comic: Comic, shelf: readonly Comic[]): Comic | undefined {
  return shelf.find((other) => areTwins(comic, other));
}

/** Twins in a steady order (OpenAI's first, then Google's), so A and B never swap. */
export function orderTwins(a: Comic, b: Comic): [Comic, Comic] {
  const rank = (c: Comic) => (houseOf(c.artist) === "openai" ? 0 : 1);
  return rank(a) <= rank(b) ? [a, b] : [b, a];
}

/** The pages both twins have (cover, page-01…, back), in reading order. */
export function sharedPages(a: Comic, b: Comic): string[] {
  const theirs = new Set(b.pages.map((p) => p.id));
  return a.pages.map((p) => p.id).filter((id) => theirs.has(id));
}
