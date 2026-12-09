"use client";

import { useEffect, useState } from "react";
import type { Example, Examples } from "@/lib/lab/examples";
import type { Showcase } from "@/lib/lab/showcase";

/** The kept examples and the live techniques feed. Read once per page. */
export function useShowcase() {
  const [data, setData] = useState<{ examples: Examples; techniques: Showcase[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/lab/showcase")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => live && setData(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);
  return { examples: data?.examples ?? {}, techniques: data?.techniques ?? [], loading: !data && !failed };
}

export const mainOf = (e: Example | undefined) => e?.outputs.find((o) => o.kind === "image")?.url;

/** What a card shows: the picture people will recognise first. */
export function coverOf(e: Example | undefined): string | undefined {
  if (!e) return undefined;
  return (e.outputs.find((o) => o.kind === "image" || o.kind === "gif" || o.kind === "glass") ?? e.outputs.find((o) => o.kind === "svg") ?? e.outputs[0])?.url;
}
