// Who you are in a room, as this device remembers it: the name you gave, the
// cursor you chose, and the cursors you earned by making comics. Private
// browsing or a full store just means nothing is remembered.

import { useSyncExternalStore } from "react";
import { forgedKey, isHeroKey } from "./heroes";

type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "comics-me";
export const NAME_MAX = 16;
const EARNED_MAX = 24;

export interface Identity {
  /** Shown under your cursor; empty shows your hero's name. */
  name: string;
  /** The cursor you chose or earned; null deals one each visit. */
  hero: string | null;
  /** Cursors earned by making comics, newest first. */
  earned: string[];
}

const NOBODY: Identity = { name: "", hero: null, earned: [] };

/** A name as shown to everyone: one line, visible characters only, short. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const line = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g, (c) => (c === "\n" || c === "\t" ? " " : ""))
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(line).slice(0, NAME_MAX).join("").trim();
}

function local(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readIdentity(store: Store | null = local()): Identity {
  try {
    const raw = store?.getItem(KEY);
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved !== "object") return NOBODY;
    const { name, hero, earned } = saved as Record<string, unknown>;
    return {
      name: cleanName(name),
      hero: isHeroKey(hero) ? hero : null,
      earned: Array.isArray(earned) ? earned.filter((k): k is string => isHeroKey(k) && k.startsWith("x:")).slice(0, EARNED_MAX) : [],
    };
  } catch {
    return NOBODY;
  }
}

let cached: Identity | null = null;
const listeners = new Set<() => void>();

export function writeIdentity(patch: Partial<Identity>, store: Store | null = local()): Identity {
  const before = readIdentity(store);
  const next: Identity = {
    name: patch.name === undefined ? before.name : cleanName(patch.name),
    hero: patch.hero === undefined ? before.hero : isHeroKey(patch.hero) ? patch.hero : before.hero,
    earned: patch.earned ?? before.earned,
  };
  try {
    store?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Not remembered; it still holds for this visit.
  }
  if (store === local()) {
    cached = next;
    for (const listener of listeners) listener();
  }
  return next;
}

/** A comic was made here: its maker earns the hero forged from it, and puts it on. */
export function earnHero(seed: string, store: Store | null = local()): string {
  const key = forgedKey(seed);
  if (!isHeroKey(key)) return readIdentity(store).hero ?? "volt";
  const before = readIdentity(store);
  writeIdentity({ hero: key, earned: [key, ...before.earned.filter((k) => k !== key)].slice(0, EARNED_MAX) }, store);
  return key;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const current = () => (cached ??= readIdentity());
const onServer = () => NOBODY;

/** Who you are on this device, kept current as it changes. */
export function useIdentity(): Identity {
  return useSyncExternalStore(subscribe, current, onServer);
}
