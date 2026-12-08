// Making a copy of a comic in storage (the rules are in ./copy.ts).

import { privateFolder } from "./auth";
import { copyJobRecord, copyRecord, type FileCopy } from "./copy";
import { createComic, getComic, uniqueComicId } from "./library";
import { isActive } from "./pipeline";
import { readBytes, readJson, writeBytes, writeJson } from "./storage";
import type { Comic } from "./types";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", json: "application/json" };
const typeOf = (path: string) => TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** Copy files a few at a time. `needed` files must be there; the rest are copied when they are. */
async function copyFiles(files: FileCopy[], needed: boolean): Promise<void> {
  const queue = [...files];
  const work = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const data = await readBytes(file.from);
      if (data) await writeBytes(file.to, data, typeOf(file.to));
      else if (needed) throw new Error("One of this comic's pages could not be read, so it was not copied.");
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, files.length) }, work));
}

/**
 * A copy of a finished comic, its words, its drawn pages and what it was made
 * from, as a new comic on the shelf. The original is only read.
 */
export async function copyComic(sourceId: string): Promise<Comic> {
  const source = await getComic(sourceId);
  if (await isActive(sourceId)) throw new Error("This comic is still being drawn. Copy it when it is finished.");
  const id = await uniqueComicId(source.title);
  const { comic, files } = copyRecord(source, id, new Date().toISOString());

  const from = privateFolder(sourceId);
  const to = privateFolder(id);
  const saved = await readJson<Record<string, unknown>>(`${from}/job.json`);
  if (!saved) throw new Error("This comic has no saved job to draw from, so a copy could not be changed.");
  const job = copyJobRecord(saved.data, from, to);
  // Where the words sit on each drawn page, when that has been worked out already (see ./letters.ts).
  const letters = comic.pages.filter((page) => page.rev).map((page) => ({ from: `${from}/letters/${page.id}.r${page.rev}.json`, to: `${to}/letters/${page.id}.r${page.rev}.json` }));

  await copyFiles(files, true);
  await copyFiles([...job.files, ...letters], false);
  await writeJson(`${to}/job.json`, job.job);
  return createComic(comic);
}
