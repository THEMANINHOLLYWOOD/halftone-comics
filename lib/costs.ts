// What each comic cost to make: every model call the pipeline makes for it,
// priced from the makers' list prices. Kept privately beside the comic's job
// (never on its public record), and only the admin can read it.
//
// The prices are estimates: list prices as of December 2026, applied to the
// token counts the API reported. A call whose API reported no usage is priced
// from a typical sheet instead, and says so.

import { privateFolder } from "./auth";
import { modelId, priceCall, round, type Usage } from "./prices";
import { isPreconditionFailed, readJson, writeJson } from "./storage";
import type { Comic } from "./types";

export { modelId, PRICES, priceCall } from "./prices";

export type CostKind = "script" | "research" | "sheet" | "poster" | "letters" | "check";

export type { Usage } from "./prices";

export interface CostEntry {
  at: string;
  kind: CostKind;
  model: string;
  /** The sheet it was for ("cover", "page-03", "back"). */
  page?: string;
  /** Which drawing of that sheet this was (1 for the first, 2 after one redraw, …). */
  rev?: number;
  /** Reference images sent with a drawing. */
  refs?: number;
  inTokens?: number;
  outTokens?: number;
  usd: number;
  /** True when priced from the token counts the API reported; false when from a typical call. */
  measured: boolean;
  /** A drawing that failed. Counted at nothing (a failed picture is not billed), but counted. */
  failed?: boolean;
}

export interface CostLog {
  entries: CostEntry[];
}

/** One call to note, with what the API reported about it. */
export type CostNote = Omit<CostEntry, "at" | "usd" | "measured" | "inTokens" | "outTokens"> & { usage?: Usage };

const costPath = (id: string) => `${privateFolder(id)}/costs.json`;

/**
 * Add calls to a comic's cost log. Never throws: counting what a comic cost
 * must never hold the comic up. Writes are compared against what was read,
 * since a redraw's run and the first run can finish at the same moment.
 */
export async function logCosts(id: string, entries: CostNote[]): Promise<void> {
  if (!entries.length) return;
  const at = new Date().toISOString();
  try {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const held = await readJson<CostLog>(costPath(id));
      const log: CostLog = held?.data && Array.isArray(held.data.entries) ? held.data : { entries: [] };
      for (const entry of entries) {
        const { usage, ...rest } = entry;
        const priced = rest.failed ? { usd: 0, measured: false } : priceCall(rest.model, usage, rest.refs ?? 0);
        log.entries.push({ ...rest, at, inTokens: usage?.inTokens, outTokens: usage?.outTokens, ...priced });
      }
      try {
        await writeJson(costPath(id), log, held ? { ifMatch: held.etag } : {});
        return;
      } catch (error) {
        if (!isPreconditionFailed(error)) throw error;
      }
    }
  } catch (error) {
    console.warn(`[costs] ${id}: could not log`, (error as Error)?.message ?? error);
  }
}

export async function logCost(id: string, note: CostNote): Promise<void> {
  return logCosts(id, [note]);
}

export async function readCosts(id: string): Promise<CostEntry[] | null> {
  const held = await readJson<CostLog>(costPath(id)).catch(() => null);
  return held?.data && Array.isArray(held.data.entries) ? held.data.entries : null;
}

/**
 * What a comic made before costs were counted probably cost, from its record:
 * each sheet drawn `rev` times by the model that drew it, its poster, and one
 * script. Every entry is a typical call, so all of it is an estimate.
 */
export function estimateFromRecord(comic: Comic): CostEntry[] {
  const at = comic.createdAt;
  const fallback = comic.artist ?? "openai/gpt-image-2.6-sunburst";
  const entries: CostEntry[] = [];
  const add = (kind: CostKind, model: string, page?: string, rev?: number) =>
    entries.push({ at, kind, model, page, rev, ...priceCall(model, undefined), measured: false });
  if (comic.script || comic.pages.length) add("script", "google/gemini-4-hydrogen");
  for (const page of comic.pages) {
    const times = Math.max(page.rev ?? 0, page.status === "ready" ? 1 : 0);
    for (let n = 1; n <= times; n += 1) add("sheet", page.artist ?? fallback, page.id, n);
  }
  if (comic.share?.status === "ready") {
    for (let n = 1; n <= Math.max(comic.share.rev ?? 1, 1); n += 1) add("poster", comic.share.artist ?? fallback, undefined, n);
  }
  return entries;
}

export interface SheetCost {
  page: string;
  usd: number;
  draws: number;
}

export interface ComicCost {
  id: string;
  title: string;
  issue?: number;
  createdAt: string;
  artist?: string;
  status: Comic["status"];
  sheets: number;
  /** "logged": every call was counted as it happened; "estimated": priced from the record afterwards. */
  source: "logged" | "estimated";
  /** Calls priced from reported token counts, out of all calls. */
  measured: number;
  calls: number;
  /** Drawings that failed (and fell back to the other house, or were tried again). */
  failed: number;
  usd: number;
  images: number;
  /** The share of the total that went on pictures (sheets and poster) and on words (script, research, letters). */
  imagesUsd: number;
  wordsUsd: number;
  perImage: number;
  perPage: number;
  /** Sheets drawn more than once cost more; the dearest ones first. */
  byPage: SheetCost[];
  byModel: Record<string, number>;
}

/** Roll a comic's calls up per image, per page and per comic. */
export function summarize(comic: Comic, entries: CostEntry[], source: ComicCost["source"]): ComicCost {
  const usd = (list: CostEntry[]) => round(list.reduce((sum, e) => sum + e.usd, 0));
  const failed = entries.filter((e) => e.failed).length;
  entries = entries.filter((e) => !e.failed);
  const images = entries.filter((e) => e.kind === "sheet" || e.kind === "poster");
  const sheets = entries.filter((e) => e.kind === "sheet");
  const pages = new Map<string, SheetCost>();
  for (const e of sheets) {
    const key = e.page ?? "?";
    const now = pages.get(key) ?? { page: key, usd: 0, draws: 0 };
    now.usd = round(now.usd + e.usd);
    now.draws += 1;
    pages.set(key, now);
  }
  const byModel: Record<string, number> = {};
  for (const e of entries) byModel[modelId(e.model)] = round((byModel[modelId(e.model)] ?? 0) + e.usd);
  const total = usd(entries);
  const sheetCount = comic.pages.length || pages.size;
  return {
    id: comic.id,
    title: comic.title,
    issue: comic.issue,
    createdAt: comic.createdAt,
    artist: comic.artist,
    status: comic.status,
    sheets: sheetCount,
    source,
    measured: entries.filter((e) => e.measured).length,
    calls: entries.length,
    failed,
    usd: total,
    images: images.length,
    imagesUsd: usd(images),
    wordsUsd: usd(entries.filter((e) => e.kind !== "sheet" && e.kind !== "poster")),
    perImage: images.length ? round(usd(images) / images.length) : 0,
    perPage: sheetCount ? round(total / sheetCount) : 0,
    byPage: [...pages.values()].sort((a, b) => b.usd - a.usd),
    byModel,
  };
}
