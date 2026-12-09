// Where playground pictures live and how the browser reaches them, plus the
// small JSON records the playground keeps (daily limits, examples, techniques).

import { randomBytes } from "node:crypto";
import { readBytes, readJson, writeBytes, writeJson, WriteConflictError } from "../storage";

export const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

/** URL the browser loads a stored playground file from (see app/api/lab/file). */
export function labUrl(path: string): string {
  return `/api/lab/file/${path}`;
}

/** The storage path behind a playground URL, or null if it is not one. */
export function labPath(url: string): string | null {
  const m = url.match(/^\/api\/lab\/file\/(lab\/[a-z0-9._/-]+)$/i);
  if (!m || m[1].includes("..")) return null;
  return m[1];
}

export function newId(): string {
  return randomBytes(6).toString("hex");
}

export async function saveOutput(data: Buffer, mime: string, folder = "out"): Promise<string> {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const path = `lab/${folder}/${day}/${newId()}.${EXT[mime] ?? "png"}`;
  await writeBytes(path, data, mime);
  return labUrl(path);
}

export async function readLab(url: string): Promise<Buffer | null> {
  const path = labPath(url);
  return path ? readBytes(path) : null;
}

/** Read, change and write a JSON record, trying again when someone else wrote first. */
export async function updateJson<T>(path: string, empty: T, change: (current: T) => T): Promise<T> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const current = await readJson<T>(path);
    const next = change(current ? current.data : structuredClone(empty));
    try {
      await writeJson(path, next, { ifMatch: current?.etag ?? "" });
      return next;
    } catch (error) {
      if (!(error instanceof WriteConflictError)) throw error;
      await new Promise((r) => setTimeout(r, 120 + Math.random() * 300));
    }
  }
  throw new Error("The playground is busy. Try again in a moment.");
}
