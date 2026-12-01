// The layout a maker gives a comic before it is drawn: which photos go on
// which sheet, and what happens there. Read safely from a request, told to
// the script writer in plain words, and turned into references for drawing.

import type { ComicRef, PagePlan } from "./types";

export const NOTE_LIMIT = 600;
export const PHOTOS_PER_SHEET = 3;

const order = (slot: PagePlan["slot"]) => (slot === "cover" ? 0 : slot === "back" ? Number.MAX_SAFE_INTEGER : slot);

/** A plan from a request body: real sheets, real photos, a sane amount of each, in book order. */
export function cleanPlan(raw: unknown, uploads: number, pages: number): PagePlan[] {
  if (!Array.isArray(raw)) return [];
  const plan: PagePlan[] = [];
  for (const entry of raw as Partial<PagePlan>[]) {
    if (!entry || typeof entry !== "object") continue;
    const slot = entry.slot;
    const known = slot === "cover" || slot === "back" || (Number.isInteger(slot) && (slot as number) >= 1 && (slot as number) <= pages);
    if (!known || plan.some((p) => p.slot === slot)) continue;
    const photos = [
      ...new Set((Array.isArray(entry.photos) ? entry.photos : []).filter((i) => Number.isInteger(i) && i >= 0 && i < uploads)),
    ].slice(0, PHOTOS_PER_SHEET);
    const note = typeof entry.note === "string" ? entry.note.replace(/\s+/g, " ").trim().slice(0, NOTE_LIMIT) : "";
    if (!note && !photos.length) continue;
    plan.push(note ? { slot: slot as PagePlan["slot"], note, photos } : { slot: slot as PagePlan["slot"], photos });
  }
  return plan.sort((a, b) => order(a.slot) - order(b.slot));
}

/** The id of the sheet a slot becomes. */
export function sheetOf(slot: PagePlan["slot"]): string {
  return typeof slot === "number" ? `page-${String(slot).padStart(2, "0")}` : slot;
}

const sheetName = (slot: PagePlan["slot"]) => (slot === "cover" ? "Front cover" : slot === "back" ? "Back cover" : `Page ${slot}`);

function listed(names: string[]): string {
  const quoted = names.map((n) => `"${n}"`);
  if (quoted.length < 2) return quoted.join("");
  return `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
}

/** The layout as the script writer is told it. `labelOf` names the photo an upload became, if it arrived. */
export function planBrief(plan: PagePlan[], labelOf: (upload: number) => string | undefined): string {
  const lines: string[] = [];
  for (const entry of plan) {
    const names = entry.photos.map(labelOf).filter((n): n is string => !!n);
    const photos = names.length ? `built around the photo${names.length > 1 ? "s" : ""} ${listed(names)}` : "";
    const said = entry.note ? entry.note.replace(/[.\s]+$/, "") : "";
    if (!said && !photos) continue;
    const body = said && photos ? `${said}. B${photos.slice(1)}` : said || photos;
    lines.push(`- ${sheetName(entry.slot)}: ${body}.`);
  }
  if (!lines.length) return "";
  return [
    "The person laid the book out themselves. Follow their layout exactly: each sheet below must show what they said, and a photo named for a sheet is what that sheet is drawn from.",
    ...lines,
    "Sheets they said nothing about are yours to write, so the story flows from one to the next.",
  ].join("\n");
}

/** The photos a maker placed, as drawing references tied to their sheets. */
export function placedRefs(plan: PagePlan[], photos: { upload?: number; file: string; label: string }[]): ComicRef[] {
  const refs: ComicRef[] = [];
  for (const entry of plan) {
    for (const index of entry.photos) {
      const photo = photos.find((p) => p.upload === index);
      if (photo) refs.push({ file: photo.file, label: photo.label, role: "placed", sheet: sheetOf(entry.slot) });
    }
  }
  return refs;
}
