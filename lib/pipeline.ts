// Making a comic, as a chain of short background steps:
//
//   ingest   read every upload and link (videos go to Gemini to be watched)
//   script   look up the real places and events the idea names, then write
//            the whole book as structured JSON
//   stills   pull reference frames out of the video
//   draw     the cover first, then the other sheets a few at a time
//   done     tidy up
//
// A server function only lives a few minutes, so a run does steps until its
// time is nearly up, then hands the rest to a fresh run (POST /api/work).
// Progress lives in two records: the comic's public manifest, and a private
// job record holding sources and reference stills.

import { randomUUID } from "node:crypto";
import { privateFolder, workerKey } from "./auth";
import { DEFAULT_ERA, ERAS, getEra, type Era } from "./eras";
import { isUserStyleId, styleOf } from "./style-shape";
import { findStyle, wornStyle } from "./styles";
import { artistRoutes, DEFAULT_ARTIST, fallbackArtist, getArtist, houseOf } from "./artists";
import { logCost, modelId } from "./costs";
import { addCost, priceCall } from "./prices";
import { drawWith, serverKeys, type Drawn, type Reference } from "./draw";
import { bestTake, CLEAN, fixNote, inspectSheet, REDRAWS, type Inspection } from "./inspect";
import {
  BILLING_MESSAGE,
  deleteFile,
  askJson,
  describeError,
  generateJson,
  image,
  isBillingError,
  isTransient,
  text,
  type Meter,
  type Part,
} from "./gemini";
import {
  createComic,
  getComic,
  nextIssueNumber,
  privatePath,
  saveShareImage,
  saveSheet,
  shareFile,
  sheetFiles,
  uniqueComicId,
  updateComic,
} from "./library";
import {
  backPrompt,
  continuationRequest,
  coverPrompt,
  editPrompt,
  pagePrompt,
  pageRange,
  referenceNote,
  scriptRequest,
  scriptSchema,
  scriptSystem,
  sharePrompt,
} from "./prompts";
import { backChange, coverChange, pageChange, type CoverWords } from "./edits";
import { marksSvg, type Mark } from "./marks";
import { appendPages, highestPageId, pageNumber, withoutPage } from "./pages";
import { findPlacePhotos, placeLabel, placeRefsFor, sheetShowsPlace, withPlacePhotos } from "./places";
import { comicFilm } from "./film-make";
import { PHOTOS_PER_SHEET, placedRefs, planBrief } from "./plan";
import { mergeResearch, placeNote, researchBrief, researchIdea, type Research } from "./research";
import { tidyShots } from "./shots";
import { classify, ingest, newIngest, toJpeg, type IngestState, type JobSource } from "./sources";
import { downloadToTemp, readBytes, readJson, removePaths, uploadPath, writeBytes, writeJson } from "./storage";
import type {
  Comic,
  ComicPage,
  ComicRef,
  ComicScript,
  GenerateRequest,
  PagePlan,
  ScriptCharacter,
  ScriptPage,
  ScriptPanel,
  UploadRef,
} from "./types";
import { grabFrame, hasFfmpeg } from "./video";

type Step = "ingest" | "script" | "stills" | "draw" | "done";

interface Job {
  /** Only the run holding this token may work on the job. */
  token: string;
  /** Last sign of life, ms since epoch. A silent job is treated as interrupted. */
  heartbeat: number;
  /** Where to reach this app to hand work on. */
  origin: string;
  step: Step;
  /** `single`: older comics made as a cover and back only. `plan`: the maker's layout. */
  request: { prompt: string; title?: string; era: string; style?: Era; pages: number; artist: string; single?: boolean; plan?: PagePlan[] };
  ingest: IngestState;
  refs: ComicRef[];
  /** Set when adding pages to a finished comic: how many story pages it already had. */
  extendFrom?: number;
  /**
   * What research found about the real places and events the idea names (see
   * ./research.ts). Private, like the rest of the job: it feeds the script and
   * the drawing prompts and is never shown to readers.
   */
  research?: Research;
}

/** Time a single background run may use; Vercel stops functions at 300s. */
const RUN_BUDGET_MS = 270_000;
/** Do not start a step this late into a run: hand it to a fresh one instead. */
const START_BY_MS: Record<Step, number> = {
  ingest: 120_000,
  script: 40_000,
  stills: 150_000,
  draw: 100_000,
  done: 250_000,
};
/**
 * A finished comic's share film is only made at the end of a run that has at
 * least this long left: on Vercel a five-sheet film took 28 seconds to make
 * (measured 8 December 2026), and one cut off partway is time spent on nothing.
 * With less room it is made the first time someone asks for it instead.
 */
const FILM_ROOM_MS = 45_000;
/** A job that has not checked in for this long was cut off. */
const STALE_MS = 7 * 60_000;
const DRAW_BATCH = 3;
/** The longest the art check may look at one take. */
const INSPECT_MS = 25_000;
/** Do not draw a failed take again with less than this left in the run. */
const REDRAW_RESERVE_MS = 110_000;
/** The art check runs unless COMIC_INSPECT=off. */
const inspecting = () => process.env.COMIC_INSPECT !== "off";
const MAX_ATTEMPTS = 3;
/** Research gets at most this long, and only what is left once the script's own time is set aside. */
const RESEARCH_BUDGET_MS = 30_000;
const SCRIPT_RESERVE_MS = 150_000;
/** Place photos are fetched while the script is written, so this costs the comic no time. */
const PLACE_PHOTO_BUDGET_MS = 20_000;
const PLACE_PHOTOS_PER_COMIC = 3;

const pad = (n: number) => String(n).padStart(2, "0");
const jobPath = (id: string) => `${privateFolder(id)}/job.json`;

/** Counts each words call for a comic as it happens (see ./costs.ts). Never waits on the count. */
function meterFor(id: string, kind: "script" | "research"): Meter {
  return (model, usage) => void logCost(id, { kind, model: modelId(model), usage });
}

async function readJob(id: string): Promise<Job | null> {
  return (await readJson<Job>(jobPath(id)))?.data ?? null;
}

async function saveJob(id: string, job: Job): Promise<void> {
  job.heartbeat = Date.now();
  await writeJson(jobPath(id), job);
}

const setProgress = (id: string, line: string) =>
  updateComic(id, (c) => void (c.progress = line)).then(() => undefined);

// ---- starting ------------------------------------------------------------

/** The style an id names: one of the studio's, or one someone made (null when that one is gone). */
export async function resolveStyle(id: string): Promise<{ era: string; style?: Era } | null> {
  if (isUserStyleId(id)) {
    const made = await findStyle(id);
    if (!made) return null;
    const style: Era = { id: made.id, name: made.name, years: made.years, blurb: made.blurb, swatch: made.swatch, art: made.art, print: made.print, lettering: made.lettering, cover: made.cover, back: made.back };
    return { era: id, style };
  }
  return ERAS.some((e) => e.id === id) ? { era: id } : null;
}

export async function startComic(request: GenerateRequest, origin: string): Promise<{ comic: Comic; token: string }> {
  // A style someone made is looked up here and carried whole; a gone one falls back to the house style.
  const chosen = (await resolveStyle(request.era)) ?? { era: isUserStyleId(request.era) ? DEFAULT_ERA : getEra(request.era).id };
  if (chosen.style) void wornStyle(chosen.era);
  const seed = request.title ?? (request.prompt.trim().split(/\s+/).slice(0, 6).join(" ") || "new comic");
  const id = await uniqueComicId(seed);
  // However little is handed over, it is a book: four pages unless more or fewer were laid out.
  const planned = request.pages > 0 ? request.pages : 4;

  const comic = await createComic({
    id,
    title: request.title ?? "Untitled",
    issue: await nextIssueNumber(),
    era: chosen.era,
    ...(chosen.style ? { style: chosen.style } : {}),
    collection: "new",
    createdAt: new Date().toISOString(),
    status: "generating",
    progress: "Reading what you dropped in…",
    prompt: request.prompt.trim() || undefined,
    artist: request.artist,
    ...(request.pair ? { pair: request.pair } : {}),
    share: { status: "pending" },
    pages: [
      { id: "cover", kind: "cover", status: "pending" },
      ...Array.from({ length: planned }, (_, i): ComicPage => ({
        id: `page-${pad(i + 1)}`,
        kind: "page",
        status: "pending",
      })),
      { id: "back", kind: "back", status: "pending" },
    ],
  });

  const token = randomUUID();
  await saveJob(id, {
    token,
    heartbeat: Date.now(),
    origin,
    step: "ingest",
    request: { prompt: request.prompt, title: request.title, era: chosen.era, ...(chosen.style ? { style: chosen.style } : {}), pages: request.pages, artist: request.artist, plan: request.plan },
    ingest: newIngest(request.uploads, request.links),
    refs: [],
  });
  return { comic, token };
}

/** Put pages back in the queue and start a run that draws them. */
async function restartDrawing(
  id: string,
  origin: string,
  pick: (page: ComicPage) => boolean,
  artist?: string,
  change?: ComicPage["edit"],
  /** Changes to the comic's own record (its words), made in the same breath. */
  rewrite?: (comic: Comic) => void,
  /** New references to draw from. */
  refs: ComicRef[] = [],
): Promise<{ comic: Comic; token: string }> {
  const job = await readJob(id);
  if (!job) throw new Error("This comic has no saved job to draw from.");
  if (job.token && Date.now() - job.heartbeat < STALE_MS) throw new Error("This comic is still being drawn.");

  const comic = await updateComic(id, (c) => {
    if (!c.script) throw new Error("This comic has no script to draw from.");
    rewrite?.(c);
    for (const page of c.pages) {
      // A new cover means a new poster to match it.
      if (pick(page) && page.kind === "cover") c.share = { ...c.share, status: "pending", attempts: 0, error: undefined };
      if (pick(page)) {
        page.status = "pending";
        page.error = undefined;
        page.attempts = 0;
        page.drawWith = artist;
        page.fallback = undefined;
        page.edit = change;
      }
    }
    c.status = "generating";
    c.error = undefined;
    c.progress = "Drawing…";
  });

  job.token = randomUUID();
  job.origin = origin;
  job.step = "draw";
  job.refs.push(...refs);
  await saveJob(id, job);
  return { comic, token: job.token };
}

/** Everything someone can change about one sheet in a single go. Nothing set: draw it again as it is. */
export interface PageEdit {
  /** What should change, in their words, with marks on the page pointing at it. */
  prompt?: string;
  marks?: Mark[];
  /** Admin only: the model to draw it with. */
  artist?: string;
  /** A story page's panels, reworded. */
  panels?: ScriptPanel[];
  /** The front cover's words. */
  cover?: Partial<CoverWords>;
  /** What the back cover shows. */
  back?: string;
  /** Photos to build the sheet around. */
  uploads?: UploadRef[];
}

/** Keep photos someone chose for one sheet where the artist can be handed them. */
async function placePhotos(id: string, pageId: string, uploads: UploadRef[]): Promise<ComicRef[]> {
  const refs: ComicRef[] = [];
  const stamp = Date.now().toString(36);
  for (const [i, upload] of uploads.slice(0, PHOTOS_PER_SHEET).entries()) {
    if (classify(upload.name, upload.mime).kind !== "image") throw new Error("Only photos can be put on a page.");
    const temp = await downloadToTemp(upload.ref, upload.name);
    try {
      const file = privatePath(id, `refs/placed-${pageId}-${stamp}-${i + 1}.jpg`);
      await writeBytes(file, await toJpeg(temp), "image/jpeg");
      refs.push({ file, label: upload.name, role: "placed", sheet: pageId });
    } finally {
      await (await import("node:fs/promises")).rm(temp, { force: true });
    }
  }
  // The copies are kept; the uploads themselves have done their job.
  await removePaths(uploads.map((u) => uploadPath(u.ref)).map((p) => (p.endsWith("/file") ? p.slice(0, -"/file".length) : p))).catch(() => undefined);
  return refs;
}

/**
 * Change one sheet and draw it again. New words are written into the script
 * first. If only words (or one thing pointed at) changed, the page as drawn is
 * revised, so the art stays; new panels or a new photo mean drawing it afresh.
 */
export async function editPage(id: string, pageId: string, origin: string, edit: PageEdit = {}) {
  const comic = await getComic(id);
  if (comic.collection !== "new") throw new Error("This comic cannot be redrawn.");
  const page = comic.pages.find((p) => p.id === pageId);
  if (!page) throw new Error("Unknown page.");
  const script = comic.script;
  if (!script) throw new Error("This comic has no script to draw from.");
  if (await isActive(id)) throw new Error("This comic is still being drawn.");

  let fresh = false;
  const said: string[] = [];
  let rewrite: ((c: Comic) => void) | undefined;

  if (page.kind === "page" && edit.panels) {
    const index = pageNumber(comic.pages, pageId) - 1;
    const before = script.pages[index];
    if (!before) throw new Error("This page has no script to change.");
    const after: ScriptPage = { ...before, panels: edit.panels };
    const change = pageChange(before, after);
    fresh = change.fresh;
    if (change.text) said.push(change.text);
    if (change.fresh || change.text) {
      rewrite = (c) => {
        if (c.script?.pages[index]) c.script.pages[index] = after;
      };
    }
  } else if (page.kind === "cover" && edit.cover) {
    const before: CoverWords = { title: script.title, blurb: script.cover.blurb, concept: script.cover.concept };
    const after: CoverWords = {
      title: edit.cover.title?.trim() || before.title,
      blurb: edit.cover.blurb ?? before.blurb,
      concept: edit.cover.concept?.trim() || before.concept,
    };
    const text = coverChange(before, after);
    if (text) {
      said.push(text);
      rewrite = (c) => {
        if (!c.script) return;
        c.title = after.title;
        c.script.title = after.title;
        c.script.cover = { concept: after.concept, blurb: after.blurb };
      };
    }
  } else if (page.kind === "back" && edit.back?.trim()) {
    const after = edit.back.trim();
    const text = backChange(script.back.concept, after);
    if (text) {
      said.push(text);
      rewrite = (c) => {
        if (c.script) c.script.back = { concept: after };
      };
    }
  }

  const placed = edit.uploads?.length ? await placePhotos(id, pageId, edit.uploads) : [];
  if (placed.length) fresh = true;

  const note = edit.prompt?.trim() ?? "";
  // Drawn afresh, the new words are already in the page's brief: only their own note needs adding.
  const change: ComicPage["edit"] = fresh
    ? note
      ? { prompt: note, marks: [], fresh: true }
      : undefined
    : said.length || note
      ? { prompt: [...said, note].filter(Boolean).join(" "), marks: note ? (edit.marks ?? []) : [] }
      : undefined;
  return restartDrawing(id, origin, (p) => p.id === pageId, edit.artist, change, rewrite, placed);
}

/** Take one story page out of a finished comic, with its script and its files. */
export async function removePage(id: string, pageId: string): Promise<Comic> {
  const comic = await getComic(id);
  if (comic.collection !== "new" || !comic.script) throw new Error("This comic cannot be changed.");
  if (await isActive(id)) throw new Error("This comic is still being drawn.");
  let gone: ComicPage | undefined;
  const updated = await updateComic(id, (c) => {
    const out = c.script ? withoutPage(c.pages, c.script, pageId) : null;
    if (!out) throw new Error("Only story pages can be removed.");
    // Its id stays used up, so nothing drawn later can land on its old addresses.
    c.pageSeq = Math.max(c.pageSeq ?? 0, highestPageId(c.pages));
    c.pages = out.pages;
    c.script = out.script;
    gone = out.removed;
  });
  const job = await readJob(id);
  if (job) {
    job.refs = job.refs.filter((ref) => !refOf(ref, pageId) || ref.role === "likeness");
    await saveJob(id, job);
  }
  if (gone?.rev) await removePaths(sheetFiles(id, pageId, gone.rev)).catch(() => undefined);
  return updated;
}

/** Does this reference belong to this sheet? Older stills name their page by number instead. */
function refOf(ref: ComicRef, pageId: string): boolean {
  if (ref.sheet) return ref.sheet === pageId;
  return ref.page !== undefined && ref.page === (Number(pageId.split("-")[1]) || 0);
}

export async function redrawFailed(id: string, origin: string, artist?: string) {
  const comic = await getComic(id);
  if (!comic.pages.some((p) => p.status === "failed")) throw new Error("Every sheet of this comic is already drawn.");
  return restartDrawing(id, origin, (page) => page.status === "failed", artist);
}

/** True while a run is (or should be) working on this comic. */
/** Draw every sheet again, same story, in another style. */
export async function restyleComic(id: string, origin: string, styleId: string) {
  const chosen = await resolveStyle(styleId);
  if (!chosen) throw new Error("That style is not around any more. Pick another.");
  if (chosen.style) void wornStyle(chosen.era);
  return restartDrawing(
    id,
    origin,
    () => true,
    undefined,
    undefined,
    (c) => {
      c.era = chosen.era;
      c.style = chosen.style;
      if (!chosen.style) delete c.style;
    },
  );
}

/** A brand-new comic from what this one was made from, with a completely different story (and maybe style). */
export async function againComic(id: string, origin: string, options: { styleId?: string; note?: string } = {}) {
  const comic = await getComic(id);
  const job = await readJob(id);
  const asked = job?.request.prompt?.trim() || comic.prompt || "";
  const uploads = (job?.ingest.items ?? []).flatMap((item) => (item.type === "upload" ? [item.upload] : []));
  const links = (job?.ingest.items ?? []).flatMap((item) => (item.type === "link" ? [item.url] : []));
  const before = comic.script ? `${comic.script.title}: ${comic.script.logline}` : comic.title;
  const twist = [
    `Tell a completely different story from the earlier comic (${before}).`,
    "New plot, new title, new turns and a new ending; keep any real people and places from the material.",
    options.note?.trim() ? `They also asked: ${options.note.trim().slice(0, 600)}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const request: GenerateRequest = {
    prompt: [asked, twist].filter(Boolean).join("\n\n").slice(0, 20_000),
    era: options.styleId ?? comic.era,
    pages: comic.pages.filter((p) => p.kind === "page").length || 4,
    artist: comic.artist ?? DEFAULT_ARTIST,
    uploads,
    links,
  };
  return startComic(request, origin);
}

export async function isActive(id: string): Promise<boolean> {
  const job = await readJob(id);
  return !!job?.token && Date.now() - job.heartbeat < STALE_MS;
}

/**
 * A comic left "generating" with no live run behind it was cut off. Close it
 * out so its finished pages are usable and the rest can be redrawn.
 */
export async function reconcile(comic: Comic): Promise<Comic> {
  if (comic.status !== "generating" || comic.collection !== "new") return comic;
  if (await isActive(comic.id)) return comic;
  const job = await readJob(comic.id);
  if (job) {
    job.token = "";
    await saveJob(comic.id, job);
  }
  return updateComic(comic.id, (c) => {
    for (const page of c.pages) {
      if (page.status === "pending") {
        page.status = "failed";
        page.error = "Interrupted before this page was drawn.";
      }
    }
    c.status = c.pages.some((p) => p.status === "ready") ? "ready" : "failed";
    c.error = c.status === "failed" ? "This comic was interrupted before anything was drawn." : undefined;
    c.progress = undefined;
  });
}

// ---- running ---------------------------------------------------------------

/**
 * Work on a job until it is done or this run's time is nearly up, then hand
 * the rest to a fresh run. Safe to call twice: only the token holder works.
 */
export async function runJob(id: string, token: string): Promise<void> {
  const started = Date.now();
  const deadline = started + RUN_BUDGET_MS;

  for (;;) {
    const job = await readJob(id);
    if (!job || job.token !== token) return;

    if (Date.now() - started > START_BY_MS[job.step]) {
      await handOff(id, job);
      return;
    }
    await saveJob(id, job);

    try {
      switch (job.step) {
        case "ingest":
          await stepIngest(id, job, deadline);
          break;
        case "script":
          await stepScript(id, job, deadline);
          break;
        case "stills":
          await stepStills(id, job);
          break;
        case "draw":
          await stepDraw(id, job, deadline);
          break;
        case "done":
          await stepDone(id, job, deadline);
          return;
      }
    } catch (error) {
      await failComic(id, job, error);
      return;
    }
  }
}

async function handOff(id: string, job: Job): Promise<void> {
  const headers: Record<string, string> = { "content-type": "application/json", "x-worker-key": workerKey() };
  // Preview deployments sit behind Vercel's login; this lets the server through.
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }
  for (let attempt = 0; attempt < 4; attempt += 1) {
    // A fresh token per attempt: if an earlier attempt does arrive late, its
    // run finds the token has moved on and stops, so the job never runs twice.
    job.token = randomUUID();
    await saveJob(id, job);
    try {
      const res = await fetch(`${job.origin}/api/work`, {
        method: "POST",
        headers,
        body: JSON.stringify({ id, token: job.token }),
        // Generous: a cold start (or a dev server compiling the route) is slow.
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) return;
    } catch {
      // Try again below.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
  }
  // Nobody picked it up; the comic will show as interrupted once it goes stale.
}

async function failComic(id: string, job: Job, error: unknown): Promise<void> {
  const message = describeError(error);
  job.token = "";
  await saveJob(id, job).catch(() => undefined);
  await updateComic(id, (c) => {
    c.status = c.pages.some((p) => p.status === "ready") ? "ready" : "failed";
    c.error = message;
    c.progress = undefined;
    for (const page of c.pages) {
      if (page.status === "pending") {
        page.status = "failed";
        page.error = message;
      }
    }
  }).catch(() => undefined);
  await cleanUp(job).catch(() => undefined);
}

// ---- steps -------------------------------------------------------------------

async function stepIngest(id: string, job: Job, deadline: number) {
  const finished = await ingest({
    id,
    state: job.ingest,
    deadline,
    progress: (line) => setProgress(id, line),
    save: () => saveJob(id, job),
  });
  if (!finished) {
    await saveJob(id, job);
    return;
  }
  // A new comic needs something to be about; more pages of an old one can simply carry on.
  const nothing = !job.request.prompt.trim() && !job.request.title && !job.request.plan?.length && job.ingest.sources.length === 0;
  if (nothing && job.extendFrom === undefined) {
    throw new Error(job.ingest.notes[0] ?? "There was nothing to work from. Add a prompt, a photo, a video or a link.");
  }
  job.step = "script";
  await saveJob(id, job);
}

async function sourceParts(sources: JobSource[]): Promise<Part[]> {
  const parts: Part[] = [];
  for (const source of sources) {
    if (source.kind === "text") {
      parts.push(text(source.text));
    } else if (source.kind === "image") {
      const bytes = await readBytes(source.file);
      if (bytes) parts.push(text(`Image — ${source.label}:`), image(bytes));
    } else {
      const label = `${source.type[0].toUpperCase()}${source.type.slice(1)} — ${source.label}:`;
      parts.push(text(label));
      parts.push(
        source.mime
          ? ({ type: source.type, uri: source.uri, mime_type: source.mime } as Part)
          : ({ type: "video", uri: source.uri } as Part),
      );
    }
  }
  return parts;
}

function tidyScript(raw: ComicScript, allowEmpty = false): ComicScript {
  const pages = (raw.pages ?? [])
    .map((page) => ({
      summary: page.summary?.trim() ?? "",
      // Every chosen shot is checked and labelled, and never the same one twice running.
      panels: tidyShots(
        (page.panels ?? [])
          .filter((panel) => panel?.action?.trim())
          .slice(0, 7)
          .map((panel) => ({ ...panel, shot: panel.shot ?? "" })),
      ),
    }))
    .filter((page) => page.panels.length > 0);
  if (!pages.length && !allowEmpty) throw new Error("The script came back without any pages. Try again with a little more direction.");
  return {
    title: raw.title?.trim().toUpperCase() || "UNTITLED",
    tagline: raw.tagline?.trim() ?? "",
    logline: raw.logline?.trim() ?? "",
    setting: raw.setting?.trim() ?? "",
    characters: (raw.characters ?? []).filter((c) => c?.name && c?.look),
    cover: { concept: raw.cover?.concept ?? raw.logline ?? "", blurb: raw.cover?.blurb ?? "" },
    pages,
    back: { concept: raw.back?.concept ?? "" },
  };
}

/** The maker's own words about the comic: all that research may read. */
function ideaOf(request: Job["request"]): string {
  return [request.title, request.prompt, ...(request.plan ?? []).map((entry) => entry.note)].filter(Boolean).join("\n");
}

/**
 * Before the script: look up the real places and events `words` names, and
 * start fetching real photographs of the places. Neither can fail the comic
 * or hold it up: research has a fixed share of the run and gives up quietly,
 * and the photos arrive while the script is being written.
 */
async function lookUp(id: string, job: Job, words: string, deadline: number): Promise<{ photos: Promise<ComicRef[]> }> {
  const budget = Math.min(RESEARCH_BUDGET_MS, deadline - Date.now() - SCRIPT_RESERVE_MS);
  const meter = meterFor(id, "research");
  const found = await researchIdea(words, budget, { ask: (options) => askJson({ ...options, meter }) }).catch(() => null);
  if (found) console.info(`[research] ${id}: ${found.findings.length} looked up via ${found.via}`);
  job.research = mergeResearch(job.research, found);
  const have = job.refs.filter((ref) => ref.role === "place");
  return { photos: placeRefs(id, job.research, have) };
}

/** Real photographs of the researched places the comic has none of yet, kept with its other private references. */
async function placeRefs(id: string, research: Research | undefined, have: ComicRef[]): Promise<ComicRef[]> {
  try {
    const known = new Set(have.map((ref) => ref.place?.toLowerCase()));
    const places = (research?.findings ?? []).filter((f) => f.kind === "place" && !known.has(f.name.toLowerCase()));
    const room = PLACE_PHOTOS_PER_COMIC - have.length;
    if (!places.length || room <= 0) return [];
    const refs: ComicRef[] = [];
    for (const photo of (await findPlacePhotos(places, PLACE_PHOTO_BUDGET_MS)).slice(0, room)) {
      const file = privatePath(id, `refs/place-${pad(have.length + refs.length + 1)}.jpg`);
      await writeBytes(file, await toJpeg(photo.data, 1024), "image/jpeg");
      refs.push({
        file,
        label: [photo.place, photo.where].filter(Boolean).join(", "),
        role: "place",
        place: photo.place,
        source: photo.source,
        credit: photo.credit,
      });
    }
    if (refs.length) console.info(`[places] ${id}: ${refs.length} reference photo${refs.length > 1 ? "s" : ""} kept`);
    return refs;
  } catch {
    return [];
  }
}

async function stepScript(id: string, job: Job, deadline: number) {
  if (job.extendFrom !== undefined) return stepMorePages(id, job, deadline);
  const era = styleOf(job.request);
  const hasVideo = job.ingest.sources.some((s) => s.kind === "media" && s.type === "video");
  const range = pageRange(job.request.pages, job.ingest.seconds, job.request.single);
  await setProgress(id, hasVideo ? "Writing the script from the video…" : "Writing the script…");

  const photos = job.ingest.sources.filter((s): s is Extract<JobSource, { kind: "image" }> => s.kind === "image");
  const plan = job.request.plan ?? [];
  const layout = planBrief(plan, (upload) => photos.find((p) => p.upload === upload)?.label);
  const looked = await lookUp(id, job, ideaOf(job.request), deadline);

  const script = tidyScript(
    await generateJson<ComicScript>({
      parts: [
        ...(await sourceParts(job.ingest.sources)),
        text(scriptRequest(job.request.prompt, job.ingest.notes, job.request.title, layout, researchBrief(job.research))),
      ],
      system: scriptSystem(era, range, hasVideo),
      schema: scriptSchema(range, hasVideo),
      deadline,
      meter: meterFor(id, "script"),
    }),
    job.request.single,
  );

  // A title the maker typed wins over the one the writer picked, letter for letter.
  if (job.request.title) script.title = job.request.title;

  // Every photo says who people are; one placed on a sheet is also what that sheet is drawn from.
  job.refs = [
    ...photos.slice(0, 4).map((s): ComicRef => ({ file: s.file, label: s.label, role: "likeness" })),
    ...placedRefs(plan, photos),
    // Real photographs of the place, for the sheets that show it.
    ...(await looked.photos),
  ];

  await updateComic(id, (c) => {
    c.title = script.title;
    c.tagline = script.tagline;
    c.script = script;
    c.sources = job.ingest.shown;
    c.pages = [
      { id: "cover", kind: "cover", status: "pending" },
      ...script.pages.map((page, i): ComicPage => ({
        id: `page-${pad(i + 1)}`,
        kind: "page",
        status: "pending",
        caption: page.summary,
      })),
      { id: "back", kind: "back", status: "pending" },
    ];
  });

  // Timestamps only mean something when there is exactly one video to seek in.
  job.step = job.ingest.videos.length === 1 && (await hasFfmpeg()) ? "stills" : "draw";
  await saveJob(id, job);
}

/** Adding to a finished comic: write only the new pages, then draw them. */
async function stepMorePages(id: string, job: Job, deadline: number) {
  const comic = await getComic(id);
  const script = comic.script;
  if (!script) throw new Error("This comic has no script to add to.");
  const era = styleOf(comic);
  const hasVideo = job.ingest.sources.some((s) => s.kind === "media" && s.type === "video");
  const range = pageRange(job.request.pages, job.ingest.seconds);
  await setProgress(id, "Writing the next pages…");
  // Only what was just asked for is looked up; what the comic already knows is kept.
  const looked = await lookUp(id, job, job.request.prompt, deadline);

  const full = scriptSchema(range, hasVideo) as { properties: Record<string, unknown> };
  const raw = await generateJson<{ pages: ScriptPage[]; characters?: ScriptCharacter[] }>({
    parts: [
      ...(await sourceParts(job.ingest.sources)),
      text(continuationRequest(script, job.request.prompt, job.ingest.notes, researchBrief(job.research))),
    ],
    system: scriptSystem(era, range, hasVideo),
    schema: {
      type: "object",
      properties: { pages: full.properties.pages, characters: full.properties.characters },
      required: ["pages", "characters"],
    },
    deadline,
    meter: meterFor(id, "script"),
  });
  const added = tidyScript({ ...script, pages: raw.pages ?? [], characters: raw.characters ?? [] }).pages;
  const known = new Set(script.characters.map((c) => c.name.toLowerCase()));
  const newcomers = (raw.characters ?? []).filter((c) => c?.name && c?.look && !known.has(c.name.toLowerCase()));

  const photos = job.ingest.sources
    .filter((s): s is Extract<JobSource, { kind: "image" }> => s.kind === "image")
    .map((s): ComicRef => ({ file: s.file, label: s.label, role: "likeness" }));
  // The newest photos lead; stills and placed photos stay with their sheets.
  job.refs = [
    ...[...photos, ...job.refs.filter((r) => r.role === "likeness")].slice(0, 6),
    ...job.refs.filter((r) => r.role !== "likeness"),
    ...(await looked.photos),
  ];

  await updateComic(id, (c) => {
    if (!c.script) return;
    c.script = { ...c.script, pages: [...c.script.pages, ...added], characters: [...c.script.characters, ...newcomers] };
    c.pages = appendPages(c.pages, added.map((p) => p.summary), c.pageSeq);
    c.sources = [...(c.sources ?? []), ...job.ingest.shown];
  });
  job.step = job.ingest.videos.length === 1 && (await hasFfmpeg()) ? "stills" : "draw";
  await saveJob(id, job);
}

/** Turn a finished comic (a single, or a short book) into a longer one with what was just added. */
export async function extendComic(
  id: string,
  request: { prompt: string; pages: number; uploads: UploadRef[]; links: string[] },
  origin: string,
): Promise<{ comic: Comic; token: string }> {
  const comic = await getComic(id);
  if (comic.collection !== "new" || !comic.script) throw new Error("This comic cannot be added to.");
  if (await isActive(id)) throw new Error("This comic is still being drawn.");
  const old = await readJob(id);
  const token = randomUUID();
  const updated = await updateComic(id, (c) => {
    c.status = "generating";
    c.error = undefined;
    c.progress = "Reading what you added…";
  });
  await saveJob(id, {
    token,
    heartbeat: Date.now(),
    origin,
    step: "ingest",
    request: {
      era: comic.era,
      artist: comic.artist ?? DEFAULT_ARTIST,
      ...old?.request,
      prompt: request.prompt,
      pages: request.pages,
      single: false,
      plan: undefined,
    },
    ingest: newIngest(request.uploads, request.links),
    refs: old?.refs ?? [],
    extendFrom: comic.script.pages.length,
  });
  return { comic: updated, token };
}

/** Stills of the cast and of each page's key moments, kept in the private folder. */
async function stepStills(id: string, job: Job) {
  await setProgress(id, "Pulling stills from the video…");
  const comic = await getComic(id);
  const script = comic.script;
  const video = job.ingest.videos[0];
  if (!script || !video) {
    job.step = "draw";
    await saveJob(id, job);
    return;
  }

  const duration = job.ingest.seconds;
  const clamp = (t: number) => Math.min(Math.max(t, 0), duration ? Math.max(duration - 0.3, 0) : t);
  const wanted: { seconds: number; ref: ComicRef }[] = [];

  let cast = 0;
  // Pages a comic already had were drawn from an earlier video: leave their stills alone.
  const from = job.extendFrom ?? 0;
  for (const character of from ? [] : script.characters) {
    if (typeof character.timestamp !== "number" || cast >= 4) continue;
    cast += 1;
    wanted.push({
      seconds: character.timestamp,
      ref: { file: privatePath(id, `refs/cast-${pad(cast)}.jpg`), label: character.name, role: "likeness" },
    });
  }
  const story = comic.pages.filter((p) => p.kind === "page");
  for (const [index, page] of script.pages.entries()) {
    const sheet = story[index]?.id;
    if (index < from || !sheet) continue;
    const stamps = page.panels.map((p) => p.timestamp).filter((t): t is number => typeof t === "number");
    // First, middle and last moment of the page: enough to stage it, cheap to send.
    const picks = [...new Set([stamps[0], stamps[Math.floor(stamps.length / 2)], stamps[stamps.length - 1]])].filter(
      (t): t is number => typeof t === "number",
    );
    for (const [n, seconds] of picks.entries()) {
      wanted.push({
        seconds,
        ref: {
          // Named for the sheet, whose id is never reused.
          file: privatePath(id, `refs/scene-${sheet}-${n + 1}.jpg`),
          label: `page ${index + 1}, ${Math.round(seconds)}s into the video`,
          role: "scene",
          sheet,
        },
      });
    }
  }

  const local = await downloadToTemp(video.ref, video.name);
  try {
    const saved: (ComicRef | null)[] = wanted.map(() => null);
    let next = 0;
    // Seeking is slow on long or high-frame-rate video, so grab several at once.
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let i = next++; i < wanted.length; i = next++) {
          const frame = await grabFrame(local, clamp(wanted[i].seconds));
          if (!frame) continue;
          await writeBytes(wanted[i].ref.file, frame, "image/jpeg");
          saved[i] = wanted[i].ref;
        }
      }),
    );
    job.refs.push(...saved.filter((ref): ref is ComicRef => ref !== null));
  } finally {
    await (await import("node:fs/promises")).rm(local, { force: true });
  }
  job.step = "draw";
  await saveJob(id, job);
}

async function stepDraw(id: string, job: Job, deadline: number) {
  const comic = await getComic(id);
  const pending = comic.pages.filter((p) => p.status === "pending");
  const coverReady = comic.pages.some((p) => p.kind === "cover" && p.status === "ready");
  const shareDue = comic.share?.status === "pending" && coverReady;
  if (!pending.length && shareDue) {
    await setProgress(id, "Painting the poster…");
    await drawShare(id, deadline);
    await saveJob(id, job);
    return;
  }
  if (!pending.length) {
    job.step = "done";
    await saveJob(id, job);
    return;
  }

  // The cover goes first: every other sheet is drawn to match it.
  const coverPending = pending.find((p) => p.kind === "cover");
  const batch = coverPending ? [coverPending] : pending.slice(0, DRAW_BATCH);
  const total = comic.pages.length;
  const done = total - pending.length;
  await setProgress(
    id,
    coverPending ? "Drawing the cover…" : `Inking the pages… ${done} of ${total} done`,
  );

  // The share poster is painted alongside the pages, once the cover it copies exists.
  const [results] = await Promise.all([
    Promise.all(batch.map((page) => drawOne(id, job, page.id, deadline))),
    shareDue && !coverPending ? drawShare(id, deadline) : Promise.resolve(),
  ]);
  const blocked = results.find((r) => r.startsWith("blocked:"));
  if (blocked) {
    // This artist cannot draw here at all; do not spend the rest of the queue finding that out.
    const message = blocked.slice("blocked:".length) || BILLING_MESSAGE;
    await updateComic(id, (c) => {
      for (const page of c.pages) {
        if (page.status === "pending") {
          page.status = "failed";
          page.error = message;
        }
      }
    });
    job.step = "done";
  }
  await saveJob(id, job);
}

/** Why a drawing failed, for the page: the artist's own account of it when it gave one (see ./draw.ts). */
function drawFailure(error: unknown): string {
  const name = (error as Error)?.name;
  return name === "ArtistUnavailableError" || name === "DrawError" ? (error as Error).message : describeError(error);
}

/** Draw one sheet and record the outcome on it. "blocked:<message>" means no sheet can be drawn. */
async function drawOne(id: string, job: Job, pageId: string, deadline: number): Promise<string> {
  try {
    await drawPage(id, job, pageId, deadline);
    return "ok";
  } catch (error) {
    const blocked = isBillingError(error) || (error as Error)?.name === "ArtistUnavailableError";
    const message = drawFailure(error);
    let tried = "";
    let switched: string | null = null;
    await updateComic(id, (c) => {
      const page = c.pages.find((p) => p.id === pageId);
      if (!page) return;
      tried = page.drawWith ?? c.artist ?? DEFAULT_ARTIST;
      page.attempts = (page.attempts ?? 0) + 1;
      // Rate limits and timeouts get another go in the next batch.
      if (!blocked && isTransient(error) && page.attempts < MAX_ATTEMPTS) return;
      // That model cannot draw it: the other house draws it instead, once, and the page says so.
      const other = page.fallback ? null : fallbackArtist(tried, serverKeys());
      if (other) {
        switched = other;
        const moveOver = (p: ComicPage) => {
          p.fallback = { from: tried, reason: message };
          p.drawWith = other;
          p.attempts = 0;
          p.status = "pending";
          p.error = undefined;
        };
        moveOver(page);
        // A model that cannot draw here at all will not draw the rest either: they move over too.
        if (blocked) {
          for (const rest of c.pages) {
            if (rest.status === "pending" && !rest.fallback && houseOf(rest.drawWith ?? c.artist) === houseOf(tried)) moveOver(rest);
          }
        }
        return;
      }
      page.status = "failed";
      page.error = message;
    });
    if (tried) await logCost(id, { kind: "sheet", model: tried, page: pageId, failed: true });
    if (switched) {
      console.warn(`[fallback] ${id}/${pageId}: ${tried} could not draw it, ${switched} will (${message})`);
      return "ok";
    }
    return blocked ? `blocked:${message}` : "failed";
  }
}

async function drawPage(id: string, job: Job, pageId: string, deadline: number): Promise<void> {
  const comic = await getComic(id);
  const script = comic.script;
  const page = comic.pages.find((p) => p.id === pageId);
  if (!script || !page) throw new Error("This comic has no script to draw from.");
  const era = styleOf(comic);
  const number = pageNumber(comic.pages, pageId);
  const words = page.kind === "page" ? script.pages[number - 1] : undefined;
  if (page.kind === "page" && !words) throw new Error("This page has no script to draw from.");
  const artist = getArtist(page.drawWith ?? comic.artist ?? DEFAULT_ARTIST);

  const refs: Reference[] = [];
  const attach = async (label: string, file: string) => {
    const bytes = await readBytes(file);
    if (!bytes) return false;
    refs.push({ label, data: bytes });
    return true;
  };

  // The cover leads: every other sheet is drawn to match it.
  let hasAnchor = false;
  if (page.kind !== "cover") {
    const cover = comic.pages.find((p) => p.kind === "cover" && p.status === "ready" && p.urls);
    if (cover?.urls) {
      // The 1280px copy is plenty for matching style, and much lighter to send.
      const bytes = await fetchSheet(cover.urls.w1280);
      if (bytes) {
        refs.push({ label: "COVER — the finished front cover of this comic", data: await toJpeg(bytes, 1024) });
        hasAnchor = true;
      }
    }
  }

  // Photos the maker put on this sheet come next: the newest few.
  const placed = job.refs.filter((r) => r.role === "placed" && r.sheet === pageId).slice(-PHOTOS_PER_SHEET);
  let hasPlaced = false;
  for (const ref of placed) {
    if (await attach(`PLACED — the maker's photo for this sheet: ${ref.label}`, ref.file)) hasPlaced = true;
  }

  let hasLikeness = false;
  const others = job.refs.filter((r) => r.role === "likeness" && !placed.some((p) => p.file === r.file));
  for (const ref of others.slice(0, 4)) {
    if (await attach(`LIKENESS — ${ref.label}`, ref.file)) hasLikeness = true;
  }

  const scenes = job.refs.filter((r) => r.role === "scene");
  const wanted =
    page.kind === "page"
      ? scenes.filter((r) => refOf(r, pageId)).slice(0, 3)
      : // Cover and back get a couple of moments from across the book for setting.
        [scenes[0], scenes[Math.floor(scenes.length / 2)]].filter((r, i, all) => r && all.indexOf(r) === i);
  let hasScene = false;
  for (const ref of wanted) {
    if (await attach(`SCENE — ${ref.label}`, ref.file)) hasScene = true;
  }

  // Real photographs of the place, on the sheets that show it: the cover and any page with a wide.
  const places: Reference[] = [];
  if (sheetShowsPlace(page.kind, words?.panels)) {
    const said = words ? [words.summary, ...words.panels.map((p) => p.action)].join(" ") : `${script.cover.concept} ${script.setting} ${script.logline}`;
    for (const ref of placeRefsFor(job.refs, said)) {
      const bytes = await readBytes(ref.file);
      if (bytes) places.push({ label: placeLabel(ref), data: bytes });
    }
  }

  // Artists that take fewer references get the most important ones: cover, the maker's photos, people, then scenes.
  // Place photos take whatever room is left.
  const kept = withPlacePhotos(refs, places, artist.refs);
  const note = referenceNote(
    hasLikeness && kept.some((r) => r.label.startsWith("LIKENESS")),
    hasScene && kept.some((r) => r.label.startsWith("SCENE")),
    hasAnchor && kept.some((r) => r.label.startsWith("COVER")),
    hasPlaced && kept.some((r) => r.label.startsWith("PLACED")),
    kept.some((r) => places.includes(r)),
  );
  // What the real place looks like, in words: every sheet gets it, since the artist cannot look anything up.
  const place = placeNote(job.research);
  const base =
    page.kind === "cover"
      ? coverPrompt(script, era, comic.issue ?? 1, note, place)
      : page.kind === "back"
        ? backPrompt(script, era, note, place)
        : pagePrompt(script, words!, number, era, note, place);

  // A requested change starts from the page as drawn, with the marks laid over a copy of it.
  let prompt = base;
  if (page.edit && page.urls && !page.edit.fresh) {
    const current = await fetchSheet(page.urls.w1280);
    if (current) {
      const jpeg = await toJpeg(current, 1024);
      const edits: Reference[] = [{ label: "CURRENT — this page as it is drawn now", data: jpeg }];
      if (page.edit.marks.length) edits.push({ label: "MARKED — the same page with red marks around what to change", data: await markPage(jpeg, page.edit.marks) });
      kept.splice(0, kept.length, ...[...edits, ...kept].slice(0, artist.refs));
      prompt = editPrompt(base, page.edit.prompt, page.edit.marks.length > 0);
    }
  } else if (page.edit?.prompt) {
    prompt = `${base}\n\nAlso: ${page.edit.prompt}`;
  }

  const rev = (page.rev ?? 0) + 1;
  // Every take is checked for slips a reader would stop at (anatomy, hands, faces, garbled words)
  // before anyone sees it; a failed take is drawn again, told what was wrong, and the cleanest is kept.
  const brief =
    page.kind === "page"
      ? [words!.summary, ...words!.panels.map((p, i) => `Panel ${i + 1}: ${p.action}${p.dialogue?.length ? ` Words: ${p.dialogue.map((d) => d.text).join(" / ")}` : ""}`)].join("\n")
      : page.kind === "cover"
        ? `The front cover: ${script.cover.concept} Title: ${script.title}.${script.cover.blurb ? ` Cover line: ${script.cover.blurb}` : ""}`
        : `The back cover: ${script.back.concept}`;
  const meter: Meter = (model, usage) => void logCost(id, { kind: "check", model: modelId(model), page: pageId, rev, usage });
  const takes: { take: Drawn; found: Inspection }[] = [];
  let spent = 0;
  let drawn: Drawn | null = await drawWith(artist.id, { prompt, refs: kept, deadline });
  for (let tries = 0; drawn; tries += 1) {
    await logCost(id, { kind: "sheet", model: drawn.artist, page: pageId, rev, refs: kept.length, usage: drawn.usage });
    // The page carries what it has cost, in the open, so its tag can show it (the full log stays private).
    spent += priceCall(drawn.artist, drawn.usage, kept.length).usd;
    const found: Inspection = inspecting()
      ? await inspectSheet({ picture: drawn.data, mime: drawn.mime, brief, meter, timeoutMs: Math.min(INSPECT_MS, deadline - Date.now() - 45_000) })
      : CLEAN;
    takes.push({ take: drawn, found });
    if (found.pass && inspecting()) console.info(`[inspect] ${id}/${pageId} take ${tries + 1} passed`);
    if (found.pass || tries >= REDRAWS || deadline - Date.now() < REDRAW_RESERVE_MS) break;
    console.warn(`[inspect] ${id}/${pageId} take ${tries + 1} rejected: ${found.problems.join(" | ")}`);
    drawn = await drawWith(artist.id, { prompt: `${prompt}\n\n${fixNote(found)}`, refs: kept, deadline }).catch((error) => {
      console.warn(`[inspect] ${id}/${pageId} redraw failed, keeping the best take so far:`, (error as Error)?.message ?? error);
      return null;
    });
  }
  const best = bestTake(takes);
  drawn = best.take;
  if (!best.found.pass) console.warn(`[inspect] ${id}/${pageId}: no clean take in ${takes.length}, kept the least bad`);
  const urls = await saveSheet(id, page, rev, drawn.data, drawn.mime);
  await updateComic(id, (c) => {
    const target = c.pages.find((p) => p.id === pageId);
    if (!target) return;
    target.urls = urls;
    target.rev = rev;
    target.status = "ready";
    target.error = undefined;
    target.attempts = 0;
    target.artist = drawn.artist;
    target.cost = addCost(target.cost, spent);
    target.drawWith = undefined;
    target.edit = undefined;
  });
  if (page.rev) await removePaths(sheetFiles(id, pageId, page.rev)).catch(() => undefined);
}

/** The artist that paints the poster: the comic's own if this server reaches it directly. */
export function shareArtist(comic: Comic, keys: { openai: boolean; gemini: boolean }): string {
  const own = getArtist(comic.artist ?? DEFAULT_ARTIST);
  return artistRoutes(own, keys)[0] === "gateway" ? DEFAULT_ARTIST : own.id;
}

/** Paint the share poster from the finished cover. Never fails the comic. */
async function drawShare(id: string, deadline: number): Promise<void> {
  const comic = await getComic(id);
  const cover = comic.pages.find((p) => p.kind === "cover" && p.status === "ready" && p.urls);
  if (!comic.script || !cover?.urls) return;
  try {
    const bytes = await fetchSheet(cover.urls.w1280);
    const refs: Reference[] = bytes
      ? [{ label: "COVER — the finished front cover of this comic", data: await toJpeg(bytes, 1024) }]
      : [];
    const research = (await readJob(id))?.research;
    const poster = { prompt: sharePrompt(comic.script, styleOf(comic), comic.issue ?? 1, placeNote(research)), refs, deadline, aspect: "landscape" as const };
    const first = shareArtist(comic, serverKeys());
    const drawn = await drawWith(first, poster).catch(async (error) => {
      // The poster is never worth failing over: the other house paints it if this one cannot.
      const other = fallbackArtist(first, serverKeys());
      if (!other || isTransient(error)) throw error;
      await logCost(id, { kind: "poster", model: first, failed: true });
      return drawWith(other, poster);
    });
    const rev = (comic.share?.rev ?? 0) + 1;
    await logCost(id, { kind: "poster", model: drawn.artist, rev, refs: refs.length, usage: drawn.usage });
    const url = await saveShareImage(id, rev, drawn.data);
    await updateComic(id, (c) => {
      c.share = { status: "ready", url, rev, artist: drawn.artist };
    });
    if (comic.share?.rev) await removePaths([shareFile(id, comic.share.rev)]).catch(() => undefined);
  } catch (error) {
    await updateComic(id, (c) => {
      const attempts = (c.share?.attempts ?? 0) + 1;
      const again = isTransient(error) && attempts < MAX_ATTEMPTS;
      c.share = { ...c.share, status: again ? "pending" : "failed", attempts, error: again ? undefined : drawFailure(error) };
    });
  }
}

/** The page with the marks drawn over it in red, for the artist to see what to change. */
async function markPage(jpeg: Buffer, marks: [number, number][][]): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(jpeg).metadata();
  const width = meta.width ?? 1024;
  const height = meta.height ?? 1536;
  return sharp(jpeg)
    .composite([{ input: Buffer.from(marksSvg(marks, width, height)), top: 0, left: 0 }])
    .jpeg({ quality: 88 })
    .toBuffer();
}

async function fetchSheet(url: string): Promise<Buffer | null> {
  if (url.startsWith("/api/files/")) return readBytes(decodeURIComponent(url.slice("/api/files/".length)));
  try {
    const res = await fetch(url);
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

async function stepDone(id: string, job: Job, deadline: number) {
  const comic = await updateComic(id, (c) => {
    // No cover to copy means no poster; the share link falls back to the cover card.
    if (c.share?.status === "pending") c.share = { ...c.share, status: "failed", error: "The cover was not drawn." };
    const ready = c.pages.filter((p) => p.status === "ready").length;
    c.status = ready > 0 ? "ready" : "failed";
    c.error = ready > 0 ? undefined : (c.pages.find((p) => p.error)?.error ?? "Nothing could be drawn.");
    c.progress = undefined;
  });
  job.token = "";
  await saveJob(id, job);
  await cleanUp(job);
  // The comic's share film, made now so that the first link preview does not wait for it. Everything else
  // is saved by this point: with too little time left, or if it fails, it is made when first asked for.
  const left = deadline - Date.now() - 5_000;
  if (comic.status === "ready" && left > FILM_ROOM_MS) await comicFilm(comic, left).catch(() => null);
}

/** Files that only mattered while the comic was being made. */
async function cleanUp(job: Job): Promise<void> {
  await Promise.all(job.ingest.remoteFiles.map((name) => deleteFile(name)));
  job.ingest.remoteFiles = [];
  const uploads = job.ingest.items.flatMap((item) => (item.type === "upload" ? [uploadPath(item.upload.ref)] : []));
  // The upload folder (local) or file (Blob) goes; the stills taken from it stay for redraws.
  await removePaths(uploads.map((p) => (p.endsWith("/file") ? p.slice(0, -"/file".length) : p)));
}
