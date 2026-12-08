// What is new on the site, said once to each visitor in a small slip under
// the Make button (components/NewsSlip.tsx). A piece of news has an end: after
// its last day it is no longer shown to anyone.

import { housesFor, type House } from "./artists";

export interface News {
  /** Remembered on the device once read, so each piece of news is said once. */
  id: string;
  title: string;
  /** One sentence. */
  line: string;
  /** What its button does, in the button's own words. */
  action: string;
  /** The house the button opens the composer on. */
  by: House["key"];
  /** The last day it is still news (UTC), as YYYY-MM-DD. */
  until: string;
}

export const NEWS: News[] = [
  {
    // Google released it on 8 December 2026; it draws for the Google house (lib/artists.ts).
    id: "nano-banana-3",
    title: "Nano Banana 3",
    line: "Google's newest image model draws comics here now.",
    action: "Make a comic with it",
    by: "google",
    until: "2027-01-08",
  },
];

/**
 * The news to show now, on a server holding these keys: the first piece still
 * within its days whose house can draw here. News about a house this server
 * cannot draw with is not news here.
 */
export function currentNews(now: Date, keys: { openai: boolean; gemini: boolean }): News | null {
  const open = new Set(housesFor(keys).map((h) => h.key));
  return NEWS.find((item) => open.has(item.by) && now.getTime() <= Date.parse(`${item.until}T23:59:59.999Z`)) ?? null;
}

// ── What this device has already been told ──────────────────────────────────

type Store = Pick<Storage, "getItem" | "setItem">;

const SEEN = "comics-news-seen";

function local(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function seen(store: Store | null): string[] {
  try {
    const list: unknown = JSON.parse(store?.getItem(SEEN) || "[]");
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

const listeners = new Set<() => void>();

export const isSeen = (id: string, store: Store | null = local()) => seen(store).includes(id);

export function markSeen(id: string, store: Store | null = local()): void {
  try {
    store?.setItem(SEEN, JSON.stringify([id, ...seen(store).filter((v) => v !== id)].slice(0, 50)));
  } catch {
    // Not remembered; it will be said again next visit.
  }
  for (const tell of listeners) tell();
}

/** For useSyncExternalStore: told when news is read here, or in another tab. */
export function subscribeNews(tell: () => void): () => void {
  listeners.add(tell);
  window.addEventListener("storage", tell);
  return () => {
    listeners.delete(tell);
    window.removeEventListener("storage", tell);
  };
}

/** The id of the news this visitor should see now, or "" (a plain value, so it can be a store's snapshot). */
export function newsToShow(keys: { openai: boolean; gemini: boolean }): string {
  const item = currentNews(new Date(), keys);
  return item && !isSeen(item.id) ? item.id : "";
}
