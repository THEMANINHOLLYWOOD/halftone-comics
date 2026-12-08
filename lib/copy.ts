// Copying a comic: the rules, with no storage in them (see ./duplicate.ts for
// the doing). A copy is a comic of its own. It has its own id and its own
// files, so nothing done to it can reach the one it came from, and removing
// the original later takes nothing away from the copy.

import type { Comic } from "./types";

export interface FileCopy {
  from: string;
  to: string;
}

const FILES = "/api/files/";

/**
 * The record of a copy of `source` under a new id, and the drawn files to copy
 * for it. Throws when the comic is not one that can be copied.
 */
export function copyRecord(source: Comic, id: string, now: string): { comic: Comic; files: FileCopy[] } {
  if (source.collection !== "new" || !source.script) throw new Error("This comic cannot be copied.");
  if (source.status === "generating") throw new Error("This comic is still being drawn. Copy it when it is finished.");

  const files = new Map<string, string>();
  const home = `comics/${source.id}/`;
  /** A file's address in the copy; anything that is not one of the source's own files is left as it is. */
  const moved = (url: string): string => {
    if (!url.startsWith(FILES)) return url;
    const from = url.slice(FILES.length);
    if (!from.startsWith(home)) return url;
    const to = `comics/${id}/${from.slice(home.length)}`;
    files.set(from, to);
    return `${FILES}${to}`;
  };

  const comic = structuredClone(source);
  comic.id = id;
  comic.createdAt = now;
  comic.copyOf = source.id;
  comic.status = "ready";
  delete comic.locked;
  delete comic.progress;
  delete comic.error;
  delete comic.canRedraw;
  for (const page of comic.pages) {
    if (page.urls) page.urls = { full: moved(page.urls.full), w1280: moved(page.urls.w1280), w640: moved(page.urls.w640), w320: moved(page.urls.w320) };
  }
  if (comic.share?.url) comic.share.url = moved(comic.share.url);
  return { comic, files: [...files].map(([from, to]) => ({ from, to })) };
}

/**
 * A comic's saved job (what it was made from, and its reference pictures),
 * for its copy: at rest, and pointing at the copy's own reference files.
 */
export function copyJobRecord(job: Record<string, unknown>, fromFolder: string, toFolder: string): { job: Record<string, unknown>; files: FileCopy[] } {
  const next = structuredClone(job);
  const files: FileCopy[] = [];
  const refs = Array.isArray(next.refs) ? (next.refs as { file?: unknown }[]) : [];
  next.refs = refs.filter((ref) => {
    if (!ref || typeof ref.file !== "string" || !ref.file.startsWith(`${fromFolder}/`)) return false;
    const to = `${toFolder}/${ref.file.slice(fromFolder.length + 1)}`;
    files.push({ from: ref.file, to });
    ref.file = to;
    return true;
  });
  // No run is working on the copy: it is finished, and free to be changed.
  next.token = "";
  next.heartbeat = 0;
  next.step = "done";
  delete next.extendFrom;
  // What a finished run tidies away (uploads, files held at the model's) belongs
  // to the original. The copy keeps what it was made from, and none of that list.
  if (next.ingest && typeof next.ingest === "object") {
    const ingest = next.ingest as Record<string, unknown>;
    const items = Array.isArray(ingest.items) ? (ingest.items as { type?: unknown }[]) : [];
    ingest.items = items.filter((item) => item?.type !== "upload");
    ingest.remoteFiles = [];
    ingest.videos = [];
    delete ingest.waiting;
  }
  return { job: next, files };
}
