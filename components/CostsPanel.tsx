"use client";

import { useEffect, useState } from "react";
import { madeBy } from "@/lib/artists";
import { api } from "@/lib/client";
import type { ComicCost } from "@/lib/costs";
import { IconClose } from "./icons";

interface Stats {
  rows: ComicCost[];
  totals: { comics: number; usd: number; perComic: number; perImage: number; perPage: number };
}

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em] text-mute";
const usd = (n: number) => (n >= 1 ? `$${n.toFixed(2)}` : `$${n.toFixed(3)}`);

/** Admin only: what each comic cost to make, per image, per page and in all. */
export function CostsPanel({ onClose, onOpen }: { onClose(): void; onOpen(id: string): void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<"usd" | "date">("usd");

  useEffect(() => {
    let live = true;
    api<Stats>("/api/admin/costs")
      .then((s) => live && setStats(s))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  const rows = [...(stats?.rows ?? [])].sort((a, b) => (sort === "usd" ? b.usd - a.usd : b.createdAt.localeCompare(a.createdAt)));
  const estimated = rows.filter((r) => r.source === "estimated").length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="What each comic cost"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
        event.stopPropagation();
      }}
      className="glass-panel fixed inset-0 z-40 flex flex-col"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 sm:px-8 sm:pt-5">
        <div>
          <p className={quiet}>Only you see this</p>
          <h2 className="font-display text-[26px] leading-tight uppercase tracking-wide">What comics cost</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="grid h-11 w-11 place-items-center rounded-full hover:bg-ink/5">
          <IconClose size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8">
        {error && <p className="py-6 text-[14px] text-accent">{error}</p>}
        {!stats && !error && <p className="py-6 text-[14px] text-mute">Adding it up…</p>}
        {stats && (
          <>
            <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["All comics", usd(stats.totals.usd), `${stats.totals.comics} comics`],
                ["Per comic", usd(stats.totals.perComic), "on average"],
                ["Per image", usd(stats.totals.perImage), "sheets and posters"],
                ["Per page", usd(stats.totals.perPage), "words included"],
              ].map(([label, value, note]) => (
                <div key={label} className="rounded-2xl bg-ink/5 px-4 py-3">
                  <dt className={quiet}>{label}</dt>
                  <dd className="mt-1 font-display text-[26px] leading-none">{value}</dd>
                  <dd className="mt-1 text-[11.5px] text-mute">{note}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[12.5px] leading-snug text-mute">
              Estimates from list prices, priced from the tokens each call used. Comics marked est. were made before counting began and are priced from a typical
              sheet{estimated ? ` (${estimated} of ${rows.length})` : ""}.
            </p>

            <div className="mt-5 flex items-center justify-between">
              <span className={quiet}>Each comic</span>
              <div className="flex rounded-full bg-ink/5 p-0.5 text-[12px]">
                {(["usd", "date"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={sort === key}
                    onClick={() => setSort(key)}
                    className={`h-8 rounded-full px-3 ${sort === key ? "bg-ink/15 shadow-[inset_0_1px_0_rgb(255_255_255/0.18)]" : "text-mute"}`}
                  >
                    {key === "usd" ? "Dearest" : "Newest"}
                  </button>
                ))}
              </div>
            </div>

            <ul className="mt-2 divide-y divide-line">
              {rows.map((row) => {
                const by = madeBy(row.artist);
                const expanded = open === row.id;
                return (
                  <li key={row.id} className="py-2.5">
                    <button type="button" onClick={() => setOpen(expanded ? null : row.id)} aria-expanded={expanded} className="flex w-full items-center gap-3 text-left">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium">{row.title}</span>
                        <span className="block font-mono text-[10.5px] text-mute">
                          No. {row.issue ?? "?"} · {by?.label ?? "?"} · {row.sheets} sheets · {row.images} images
                          {row.failed ? ` · ${row.failed} failed` : ""}
                          {row.source === "estimated" ? " · est." : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-display text-[19px] leading-none">{usd(row.usd)}</span>
                        <span className="block font-mono text-[10px] text-mute">{usd(row.perPage)}/page</span>
                      </span>
                    </button>
                    {expanded && (
                      <div className="mt-2 rounded-xl bg-ink/5 px-3 py-2.5 text-[12.5px]">
                        <p className="text-mute">
                          Pictures {usd(row.imagesUsd)} · words {usd(row.wordsUsd)} · {usd(row.perImage)} per image · {row.measured} of {row.calls} calls measured
                        </p>
                        <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] sm:grid-cols-3">
                          {row.byPage.map((p) => (
                            <li key={p.page} className="flex justify-between gap-2">
                              <span className="truncate">
                                {p.page}
                                {p.draws > 1 ? ` ×${p.draws}` : ""}
                              </span>
                              <span>{usd(p.usd)}</span>
                            </li>
                          ))}
                        </ul>
                        <ul className="mt-2 space-y-0.5 font-mono text-[11px] text-mute">
                          {Object.entries(row.byModel).map(([model, cost]) => (
                            <li key={model} className="flex justify-between gap-2">
                              <span className="truncate">{model}</span>
                              <span>{usd(cost)}</span>
                            </li>
                          ))}
                        </ul>
                        <button type="button" onClick={() => onOpen(row.id)} className={`${quiet} mt-2 h-8 hover:text-ink`}>
                          Open this comic
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
