"use client";

// Everyone's styles in the browser: fetched once, shared by every picker, and
// a style made here shows up at once without a refetch.

import { useSyncExternalStore } from "react";
import { ERAS, type Era } from "./eras";
import type { UserStyle } from "./style-shape";

let made: UserStyle[] = [];
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

function load(): void {
  if (loaded || loading || typeof window === "undefined") return;
  loading = fetch("/api/styles", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { styles: [] }))
    .then((body: { styles?: UserStyle[] }) => {
      const fresh = Array.isArray(body.styles) ? body.styles : [];
      // Keep any made here that the list has not caught up with.
      const ids = new Set(fresh.map((s) => s.id));
      made = [...made.filter((s) => !ids.has(s.id)), ...fresh];
      loaded = true;
    })
    .catch(() => undefined)
    .finally(() => {
      loading = null;
      tell();
    });
}

const EMPTY: UserStyle[] = [];

/** People's styles, newest first (empty until they arrive). */
export function useMadeStyles(): UserStyle[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      load();
      return () => listeners.delete(listener);
    },
    () => made,
    () => EMPTY,
  );
}

/** Every style there is, the studio's first, by id. */
export function findAnyStyle(id: string): Era | undefined {
  return ERAS.find((e) => e.id === id) ?? made.find((s) => s.id === id);
}

export function allStyles(): { id: string; name: string }[] {
  return [...ERAS, ...made].map((s) => ({ id: s.id, name: s.name }));
}

/** Make a style from a few words; everyone gets it. */
export async function makeStyle(look: string, name?: string, by?: string): Promise<UserStyle> {
  const response = await fetch("/api/styles", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ look, name, by }),
  });
  const body = (await response.json().catch(() => ({}))) as { style?: UserStyle; error?: string };
  if (!response.ok || !body.style) throw new Error(body.error ?? "That style could not be made. Try again.");
  made = [body.style, ...made.filter((s) => s.id !== body.style!.id)];
  tell();
  return body.style;
}
