// What someone handed the studio, read safely from a request body. Shared by
// making a comic and adding pages to one.

import { DEFAULT_ARTIST, MODEL_ID, publicArtist } from "./artists";
import { ERAS } from "./eras";
import { isUserStyleId } from "./style-shape";
import { cleanPlan } from "./plan";
import { cleanTitle } from "./prompts";
import { isUploadRef } from "./storage";
import type { GenerateRequest, UploadRef } from "./types";

/** A pair id the studio makes for a run drawn by both models. */
const PAIR_ID = /^[a-z0-9]{8,32}$/;

export function readMaterial(raw: unknown, options: { admin?: boolean } = {}): GenerateRequest {
  const body = (raw && typeof raw === "object" ? raw : {}) as Partial<GenerateRequest>;
  const strings = (value: unknown, limit: number) =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, limit) : [];
  const uploads = (Array.isArray(body.uploads) ? body.uploads : [])
    .filter((u): u is UploadRef => !!u && typeof u.ref === "string" && isUploadRef(u.ref) && typeof u.name === "string")
    .slice(0, 12)
    .map((u) => ({
      ref: u.ref,
      name: u.name.slice(0, 200),
      mime: typeof u.mime === "string" ? u.mime : "",
      size: Number(u.size) || 0,
    }));
  const pages = Math.min(Math.max(Math.round(Number(body.pages) || 0), 0), 12);
  const plan = cleanPlan(body.plan, uploads.length, pages || 4);
  return {
    // A story can be as long as someone cares to write it.
    prompt: typeof body.prompt === "string" ? body.prompt.slice(0, 20_000) : "",
    title: cleanTitle(body.title),
    era: ERAS.some((era) => era.id === body.era) || isUserStyleId(body.era) ? (body.era as string) : ERAS[0].id,
    pages,
    // Everyone chooses between the two houses; only the admin picks any model.
    artist: options.admin && typeof body.artist === "string" && MODEL_ID.test(body.artist) ? body.artist : (publicArtist(body.artist) ?? DEFAULT_ARTIST),
    uploads,
    links: strings(body.links, 6),
    ...(plan.length ? { plan } : {}),
    ...(typeof body.pair === "string" && PAIR_ID.test(body.pair) ? { pair: body.pair } : {}),
  };
}

/** Uploads named in a request body, tidied the same way. */
export function readUploads(raw: unknown): UploadRef[] {
  return readMaterial({ uploads: raw }).uploads;
}

export function hasMaterial(m: GenerateRequest): boolean {
  return !!m.prompt.trim() || !!m.title || m.uploads.length > 0 || m.links.length > 0;
}
