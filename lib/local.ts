// What this device remembers: comics it has opened (their seal is broken)
// and comics it made (never bagged for their maker). Private
// browsing or a full store just means nothing is remembered.

type Store = Pick<Storage, "getItem" | "setItem">;

const OPENED = "comics-opened";
const MADE = "comics-made";
const LIMIT = 500;

function local(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readList(key: string, store: Store | null): string[] {
  try {
    const raw = store?.getItem(key);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function addTo(key: string, id: string, store: Store | null): void {
  try {
    const list = readList(key, store).filter((v) => v !== id);
    store?.setItem(key, JSON.stringify([id, ...list].slice(0, LIMIT)));
  } catch {
    // Not remembered; fine.
  }
}

export const isOpened = (id: string, store: Store | null = local()) => readList(OPENED, store).includes(id);
export const markOpened = (id: string, store: Store | null = local()) => addTo(OPENED, id, store);
export const isMade = (id: string, store: Store | null = local()) => readList(MADE, store).includes(id);
export const markMade = (id: string, store: Store | null = local()) => addTo(MADE, id, store);

// ---- maker keys ------------------------------------------------------------

// Making a comic (or a copy of one) hands this device a key for it. Only a
// request carrying that key may lock the comic, or change it while it is
// locked (see ./maker.ts). The key never leaves this device except with a
// request about that one comic.

const KEYS = "comics-keys";

function readKeys(store: Store | null): Record<string, string> {
  try {
    const raw = store?.getItem(KEYS);
    const map: unknown = raw ? JSON.parse(raw) : {};
    if (!map || typeof map !== "object" || Array.isArray(map)) return {};
    return Object.fromEntries(Object.entries(map as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string" && !!entry[1]));
  } catch {
    return {};
  }
}

export function keyFor(id: string, store: Store | null = local()): string {
  return readKeys(store)[id] ?? "";
}

export function rememberKey(id: string, key: string, store: Store | null = local()): void {
  if (!id || !key) return;
  try {
    const kept = Object.entries(readKeys(store)).filter(([known]) => known !== id);
    store?.setItem(KEYS, JSON.stringify(Object.fromEntries([[id, key], ...kept].slice(0, LIMIT))));
  } catch {
    // Not remembered; fine.
  }
}

/** The comic a request to this site's API is about ("" when it is about none). */
export function comicOf(url: string): string {
  return url.match(/^\/api\/comics\/([a-z0-9-]+)(?:[/?]|$)/)?.[1] ?? "";
}
