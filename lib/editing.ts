"use client";

// The editor's shared state on this device: the drafts being typed (one per
// sheet) and each comic's words. Whatever is editing a comic (the side panel,
// the text boxes on the page, the board) reads and writes the same ones.

import { useEffect, useSyncExternalStore } from "react";
import { api } from "./client";
import { editBody, EMPTY, type Draft, type Written } from "./drafts";
import { markMade, rememberKey } from "./local";
import type { Comic, ComicPage, ComicScript, UploadRef } from "./types";

type Listener = () => void;

// ---- drafts ----------------------------------------------------------------

let drafts: Record<string, Draft> = {};
const draftListeners = new Set<Listener>();
const tellDrafts = () => draftListeners.forEach((listener) => listener());

/** The key a sheet's draft is kept under. */
export const draftKey = (comicId: string, pageId: string) => `${comicId}:${pageId}`;

export function changeDraft(key: string, patch: Partial<Draft>): void {
  if (!key) return;
  drafts = { ...drafts, [key]: { ...(drafts[key] ?? EMPTY), ...patch } };
  tellDrafts();
}

export function clearDraft(key: string): void {
  if (!(key in drafts)) return;
  const rest = { ...drafts };
  delete rest[key];
  drafts = rest;
  tellDrafts();
}

/** Every draft on this device as it is right now (outside a component; inside one, use `useDrafts`). */
export function draftsNow(): Record<string, Draft> {
  return drafts;
}

/**
 * A change to `from` went into its copy `to` instead: the changes to its other
 * sheets that have not been sent yet go to the copy too, so they are still
 * there when the copy opens. `sent` is the sheet whose change was just sent.
 */
export function carryDrafts(from: Comic, to: Comic, sent?: string): void {
  if (from.id === to.id) return;
  const next = { ...drafts };
  let moved = false;
  for (const page of from.pages) {
    const key = draftKey(from.id, page.id);
    const draft = next[key];
    if (!draft) continue;
    if (page.id !== sent && to.pages.some((p) => p.id === page.id)) next[draftKey(to.id, page.id)] = draft;
    delete next[key];
    moved = true;
  }
  if (!moved) return;
  drafts = next;
  tellDrafts();
}

const subscribeDrafts = (listener: Listener) => {
  draftListeners.add(listener);
  return () => void draftListeners.delete(listener);
};
const noDrafts: Record<string, Draft> = {};

/** Every draft on this device, by sheet key. */
export function useDrafts(): Record<string, Draft> {
  return useSyncExternalStore(
    subscribeDrafts,
    () => drafts,
    () => noDrafts,
  );
}

// ---- scripts ---------------------------------------------------------------

let scripts: Record<string, ComicScript | null> = {};
const scriptListeners = new Set<Listener>();
const fetching = new Map<string, Promise<void>>();

/** Read a comic's words again (after a redraw they may have changed). One request at a time per comic. */
export function loadScript(comicId: string): Promise<void> {
  const running = fetching.get(comicId);
  if (running) return running;
  const run = api<{ script: ComicScript | null }>(`/api/comics/${comicId}/script`)
    .then((r) => r.script)
    .catch(() => null)
    .then((script) => {
      scripts = { ...scripts, [comicId]: script };
      fetching.delete(comicId);
      scriptListeners.forEach((listener) => listener());
    });
  fetching.set(comicId, run);
  return run;
}

const subscribeScripts = (listener: Listener) => {
  scriptListeners.add(listener);
  return () => void scriptListeners.delete(listener);
};
const noScripts: Record<string, ComicScript | null> = {};

/**
 * A comic's words. `loaded` is false until they have been fetched once;
 * `script` is null when the comic has none saved. Pass the comic's `busy`
 * state: the words are read again whenever a run starts or finishes.
 */
export function useScript(comicId: string, busy: boolean): { script: ComicScript | null; loaded: boolean } {
  const all = useSyncExternalStore(
    subscribeScripts,
    () => scripts,
    () => noScripts,
  );
  useEffect(() => {
    if (comicId) void loadScript(comicId);
  }, [comicId, busy]);
  return { script: all[comicId] ?? null, loaded: comicId in all };
}

// ---- sending ---------------------------------------------------------------

/**
 * The comic a change goes to: this one, or, when its maker locked it and this
 * is someone else (`copying`), a copy made now that is theirs to change.
 */
export async function changeTarget(comicId: string, copying: boolean): Promise<{ id: string; copied: boolean }> {
  if (!copying) return { id: comicId, copied: false };
  const made = await api<{ comic: Comic; maker: string }>(`/api/comics/${comicId}/copy`, { method: "POST" });
  rememberKey(made.comic.id, made.maker);
  markMade(made.comic.id);
  return { id: made.comic.id, copied: true };
}

/**
 * Send one sheet's draft: the sheet is redrawn with what changed (with nothing
 * changed, it is a new take on the same page). Resolves with the comic as the
 * server now has it; `copied` says the change went into a fresh copy instead.
 */
export async function sendDraft(options: {
  comic: Comic;
  page: ComicPage;
  draft: Draft;
  written: Written;
  copying: boolean;
  marks?: [number, number][][];
  uploads?: UploadRef[];
  artist?: string;
}): Promise<{ comic: Comic; copied: boolean }> {
  const { comic, page, draft, written, copying } = options;
  const body = editBody(page.kind, draft, written, { marks: options.marks, uploads: options.uploads, artist: options.artist });
  const { id, copied } = await changeTarget(comic.id, copying);
  const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${id}/pages/${page.id}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  clearDraft(draftKey(comic.id, page.id));
  return { comic: fresh, copied };
}
