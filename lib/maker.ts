// Who made a comic. There are no accounts: making a comic (or a copy of one)
// issues a key to the device that asked, and only the key's SHA-256 is kept,
// in the comic's private folder. A request that carries the key (in
// `x-maker-key`) is the maker's. The maker may lock the comic; while it is
// locked, only the maker (or the admin) changes it, and anyone else changes a
// copy of their own (see ./copy.ts).

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { isAdmin } from "./admin";
import { getComic, privatePath } from "./library";
import { readJson, writeJson } from "./storage";
import type { Comic } from "./types";

export function newMakerKey(): string {
  return randomBytes(24).toString("base64url");
}

export function makerHash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Whether `given` is the key whose hash was stored. No key, or no record, never matches. */
export function keyMatches(hash: string | undefined | null, given: string | undefined | null): boolean {
  if (!given || !hash || !/^[0-9a-f]{64}$/.test(hash)) return false;
  return timingSafeEqual(Buffer.from(hash, "hex"), createHash("sha256").update(given).digest());
}

const makerPath = (id: string) => privatePath(id, "maker.json");

/** Issue the key for a comic just made. Returned once, to its maker; only its hash is stored. */
export async function issueMakerKey(id: string): Promise<string> {
  const key = newMakerKey();
  await writeJson(makerPath(id), { hash: makerHash(key), at: new Date().toISOString() });
  return key;
}

export async function isMaker(request: Request, id: string): Promise<boolean> {
  const given = request.headers.get("x-maker-key");
  if (!given) return false;
  const stored = await readJson<{ hash?: string }>(makerPath(id));
  return keyMatches(stored?.data.hash, given);
}

/** Whether this request may lock, unlock, or (while it is locked) change the comic. */
export async function ownsComic(request: Request, id: string): Promise<boolean> {
  return (await isMaker(request, id)) || (await isAdmin(request));
}

export const LOCKED_MESSAGE = "Its maker locked this comic. Make a copy and change that instead.";

/**
 * For routes that change a comic: a response to send back when the comic is
 * locked and this request is not its maker's, or null when it may go ahead.
 */
export async function lockedOut(request: Request, id: string): Promise<NextResponse | null> {
  let comic: Comic;
  try {
    comic = await getComic(id);
  } catch {
    // Not there: let the route say so in its own way.
    return null;
  }
  if (!comic.locked || (await ownsComic(request, id))) return null;
  return NextResponse.json({ error: LOCKED_MESSAGE, locked: true }, { status: 423 });
}
