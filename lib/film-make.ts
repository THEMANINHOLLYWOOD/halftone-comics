// Making a comic's share film and keeping it with the comic (the rules are in
// ./film.ts). A film is made once for a given set of drawn sheets, the first
// time someone asks for it, and read from storage after that.

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { filmArgs, filmKey, filmPath, filmSheets } from "./film";
import { readBytes, readJson, removePaths, writeBytes, writeJson } from "./storage";
import type { Comic } from "./types";
import { ffmpegPath } from "./video";

const run = promisify(execFile);

/** Films being made right now, so two people asking at once share one making. */
const making = new Map<string, Promise<Buffer | null>>();

/** The largest film that can be sent: a function may answer with 4.5 MB at most. */
const LARGEST = 4_300_000;

/** As long as a film may take to make, unless the caller has less time than that. */
const LONGEST_MS = 150_000;

/**
 * Why a film could not be made, for the log: how ffmpeg ended and the last
 * thing it said. (The error's own message is the whole command line first,
 * which is long and says nothing.)
 */
export function whyFailed(error: unknown): string {
  const e = error as { stderr?: unknown; code?: unknown; signal?: unknown; message?: unknown } | null;
  const ran = typeof e?.stderr === "string";
  if (!ran) return String(e?.message ?? error).slice(0, 500);
  const how = e?.signal ? `killed by ${String(e.signal)}` : `exit ${String(e?.code ?? "unknown")}`;
  const all = (e.stderr as string).trim();
  // ffmpeg names the cause first and then says, many times over, that it stopped.
  const said = all.length <= 850 ? all : `${all.slice(0, 600)} … ${all.slice(-240)}`;
  return said ? `${how}: ${said}` : how;
}

/** Which film a comic has in storage, so the one before it can be taken away when a sheet is redrawn. */
const notePath = (id: string) => `comics/${id}/film.json`;

async function keep(comic: Comic, key: string, film: Buffer): Promise<void> {
  await writeBytes(filmPath(comic.id, key), film, "video/mp4");
  const before = await readJson<{ key?: unknown }>(notePath(comic.id)).catch(() => null);
  const old = before?.data.key;
  if (typeof old === "string" && old !== key && /^[a-z0-9]{1,16}$/.test(old)) await removePaths([filmPath(comic.id, old)]).catch(() => undefined);
  await writeJson(notePath(comic.id), { key }).catch(() => undefined);
}

async function make(comic: Comic, key: string, within: number): Promise<Buffer | null> {
  const bin = await ffmpegPath();
  if (!bin) return null;
  const sheets = filmSheets(comic);
  const dir = await mkdtemp(path.join(os.tmpdir(), "comic-film-"));
  try {
    const inputs: string[] = [];
    for (const [i, sheet] of sheets.entries()) {
      const data = await readBytes(sheet.file);
      // A sheet that cannot be read is left out; the film goes on without it.
      if (!data) continue;
      const name = path.join(dir, `sheet-${i}.jpg`);
      await writeFile(name, data);
      inputs.push(name);
    }
    if (inputs.length < 2) return null;
    const out = path.join(dir, "film.mp4");
    await run(bin, filmArgs(inputs, out), { timeout: within, killSignal: "SIGKILL", maxBuffer: 1 << 20 });
    const film = await readFile(out);
    if (!film.length || film.length > LARGEST) return null;
    await keep(comic, key, film);
    return film;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * A comic's film: read from storage when it has been made for the sheets as
 * they are now, made (and kept) when it has not. Null when there is nothing to
 * film, or it could not be made within `within` milliseconds.
 */
export async function comicFilm(comic: Comic, within = LONGEST_MS): Promise<Buffer | null> {
  const sheets = filmSheets(comic);
  if (!sheets.length || comic.status === "generating") return null;
  const key = filmKey(sheets);
  const file = filmPath(comic.id, key);
  const kept = await readBytes(file).catch(() => null);
  if (kept) return kept;
  const running = making.get(file);
  if (running) return running;
  const work = make(comic, key, Math.max(1, Math.min(within, LONGEST_MS)))
    .catch((error) => {
      console.error(`[film] ${comic.id} could not be made: ${whyFailed(error)}`);
      return null;
    })
    .finally(() => making.delete(file));
  making.set(file, work);
  return work;
}
