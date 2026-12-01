// The make-a-comic board, as plain data: a cover, some story pages and a back
// cover, each with an optional note and the photos placed on it. Kept apart
// from the screen so the rules (what is sent, what counts as a choice) are
// easy to check.

import type { PagePlan, UploadRef } from "./types";

export const DEFAULT_PAGES = 4;
export const MAX_PAGES = 12;
export const PHOTOS_PER_SHEET = 3;

export interface Slot {
  key: string;
  note: string;
  /** Keys of the files placed here. */
  photos: string[];
}

export interface Board {
  cover: Slot;
  pages: Slot[];
  back: Slot;
}

export interface Draft {
  title: string;
  story: string;
  era: string;
  links: string[];
  /** Everything attached, in order; `upload` is set once a file has arrived. */
  files: { key: string; upload?: UploadRef }[];
  board: Board;
}

const blank = (key: string): Slot => ({ key, note: "", photos: [] });

export function newBoard(key: () => string): Board {
  return { cover: blank(key()), pages: Array.from({ length: DEFAULT_PAGES }, () => blank(key())), back: blank(key()) };
}

const slots = (board: Board): Slot[] => [board.cover, ...board.pages, board.back];
const said = (slot: Slot) => !!slot.note.trim() || slot.photos.length > 0;

/** Has the maker laid anything out, or is the book still as it was dealt? */
export function boardTouched(board: Board): boolean {
  return board.pages.length !== DEFAULT_PAGES || slots(board).some(said);
}

function change(board: Board, key: string, edit: (slot: Slot) => Slot): Board {
  const apply = (slot: Slot) => (slot.key === key ? edit(slot) : slot);
  return { cover: apply(board.cover), pages: board.pages.map(apply), back: apply(board.back) };
}

export function setNote(board: Board, slotKey: string, note: string): Board {
  return change(board, slotKey, (slot) => ({ ...slot, note }));
}

export function placePhoto(board: Board, slotKey: string, photo: string): Board {
  return change(board, slotKey, (slot) =>
    slot.photos.includes(photo) || slot.photos.length >= PHOTOS_PER_SHEET ? slot : { ...slot, photos: [...slot.photos, photo] },
  );
}

export function unplacePhoto(board: Board, slotKey: string, photo: string): Board {
  return change(board, slotKey, (slot) => ({ ...slot, photos: slot.photos.filter((p) => p !== photo) }));
}

/** A file was removed: take it off every sheet. */
export function forgetPhoto(board: Board, photo: string): Board {
  const drop = (slot: Slot) => (slot.photos.includes(photo) ? { ...slot, photos: slot.photos.filter((p) => p !== photo) } : slot);
  return { cover: drop(board.cover), pages: board.pages.map(drop), back: drop(board.back) };
}

export function addPage(board: Board, key: string): Board {
  return board.pages.length >= MAX_PAGES ? board : { ...board, pages: [...board.pages, blank(key)] };
}

export function removePage(board: Board, slotKey: string): Board {
  if (board.pages.length <= 1) return board;
  return { ...board, pages: board.pages.filter((p) => p.key !== slotKey) };
}

export function movePage(board: Board, slotKey: string, direction: -1 | 1): Board {
  const from = board.pages.findIndex((p) => p.key === slotKey);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= board.pages.length) return board;
  const pages = [...board.pages];
  [pages[from], pages[to]] = [pages[to], pages[from]];
  return { ...board, pages };
}

export interface ComposeRequest {
  prompt: string;
  title?: string;
  era: string;
  /** 0: the default book. A number: the pages the maker laid out. */
  pages: number;
  uploads: UploadRef[];
  links: string[];
  plan?: PagePlan[];
}

/** What is sent to start the comic. */
export function buildRequest(draft: Draft): ComposeRequest {
  const sent = draft.files.filter((f) => f.upload);
  const indexOf = new Map(sent.map((f, i) => [f.key, i]));
  const request: ComposeRequest = {
    prompt: draft.story.trim(),
    title: draft.title.trim() || undefined,
    era: draft.era,
    pages: boardTouched(draft.board) ? draft.board.pages.length : 0,
    uploads: sent.map((f) => f.upload!),
    links: draft.links,
  };
  if (!request.title) delete request.title;

  const plan: PagePlan[] = [];
  const entry = (slot: PagePlan["slot"], from: Slot) => {
    const photos = from.photos.map((key) => indexOf.get(key)).filter((i): i is number => i !== undefined);
    const note = from.note.replace(/\s+/g, " ").trim();
    if (note) plan.push({ slot, note, photos });
    else if (photos.length) plan.push({ slot, photos });
  };
  entry("cover", draft.board.cover);
  draft.board.pages.forEach((page, i) => entry(i + 1, page));
  entry("back", draft.board.back);
  if (plan.length) request.plan = plan;
  return request;
}

/** Enough to make something from, and nothing still on its way up. */
export function canStart(draft: Draft, uploading: boolean): boolean {
  if (uploading) return false;
  return !!draft.title.trim() || !!draft.story.trim() || draft.links.length > 0 || draft.files.some((f) => f.upload);
}
