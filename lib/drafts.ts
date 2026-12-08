// What someone has typed for one sheet and not sent yet. The side panel, the
// text boxes on the page and the board all edit the same draft, so the rules
// for reading and changing it live here, away from any one of them.

import { pageNumber } from "./pages";
import type { ComicPage, ComicScript, PageKind, ScriptPanel, UploadRef } from "./types";

export interface CoverDraft {
  title: string;
  blurb: string;
  concept: string;
}

export interface Draft {
  /** What should change in the drawing, in the maker's words. */
  note: string;
  panels?: ScriptPanel[];
  cover?: CoverDraft;
  back?: string;
  /** Keys of photos chosen for this sheet. */
  photos: string[];
}

export const EMPTY: Draft = { note: "", photos: [] };

/** One piece of a page's words: a balloon, a caption, a sound, or what a panel shows. */
export type Spot =
  | { kind: "balloon"; panel: number; index: number }
  | { kind: "caption" | "sfx" | "action"; panel: number };

export const sameSpot = (a: Spot | null, b: Spot | null) =>
  !!a && !!b && a.kind === b.kind && a.panel === b.panel && (a.kind !== "balloon" || a.index === (b as { index: number }).index);

export function spotText(panels: ScriptPanel[], spot: Spot): string {
  const panel = panels[spot.panel];
  if (!panel) return "";
  if (spot.kind === "balloon") return panel.dialogue?.[spot.index]?.text ?? "";
  if (spot.kind === "caption") return panel.caption ?? "";
  if (spot.kind === "sfx") return panel.sfx ?? "";
  return panel.action ?? "";
}

/** The panels with one spot reworded. A spot that is not on the page changes nothing. */
export function setSpot(panels: ScriptPanel[], spot: Spot, value: string): ScriptPanel[] {
  const panel = panels[spot.panel];
  if (!panel) return panels;
  if (spot.kind === "balloon" && !panel.dialogue?.[spot.index]) return panels;
  const next: ScriptPanel =
    spot.kind === "balloon"
      ? { ...panel, dialogue: panel.dialogue.map((line, i) => (i === spot.index ? { ...line, text: value } : line)) }
      : spot.kind === "caption"
        ? { ...panel, caption: value }
        : spot.kind === "sfx"
          ? { ...panel, sfx: value }
          : { ...panel, action: value };
  return panels.map((p, i) => (i === spot.panel ? next : p));
}

/** A sheet's words as the comic has them now. */
export interface Written {
  panels?: ScriptPanel[];
  cover?: CoverDraft | null;
  back?: string;
}

/** What the script says is on one sheet: a story page's panels, the cover's words, or the back's picture. */
export function writtenFor(script: ComicScript | null, pages: ComicPage[], page: ComicPage | undefined): Written {
  if (!script || !page) return {};
  if (page.kind === "page") return { panels: script.pages[pageNumber(pages, page.id) - 1]?.panels };
  if (page.kind === "cover") return { cover: { title: script.title, blurb: script.cover.blurb, concept: script.cover.concept } };
  return { back: script.back.concept };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether the draft's words differ from the sheet as written. */
export function wordsChanged(kind: PageKind, draft: Draft, written: Written): boolean {
  if (kind === "page") return !!draft.panels && !!written.panels && !same(draft.panels, written.panels);
  if (kind === "cover") return !!draft.cover && !!written.cover && !same(draft.cover, written.cover);
  return draft.back !== undefined && draft.back.trim() !== (written.back ?? "").trim();
}

/** Whether panels were added or taken away, so the page is laid out and drawn again. */
export function panelsMoved(kind: PageKind, draft: Draft, written: Written): boolean {
  return kind === "page" && !!draft.panels && !!written.panels && draft.panels.length !== written.panels.length;
}

/** The body of the request that redraws a sheet: only what was changed goes in. */
export function editBody(
  kind: PageKind,
  draft: Draft,
  written: Written,
  extra: { marks?: [number, number][][]; uploads?: UploadRef[]; artist?: string },
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const note = draft.note.trim();
  if (note) {
    body.prompt = note;
    body.marks = extra.marks ?? [];
  }
  if (wordsChanged(kind, draft, written)) {
    if (kind === "page") body.panels = draft.panels;
    if (kind === "cover") body.cover = draft.cover;
    if (kind === "back") body.back = draft.back;
  }
  if (extra.uploads?.length) body.uploads = extra.uploads;
  if (extra.artist) body.artist = extra.artist;
  return body;
}
