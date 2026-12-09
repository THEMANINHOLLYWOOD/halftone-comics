"use client";

import { madeBy } from "@/lib/artists";
import { pageUrl } from "@/lib/client";
import { BUILD_STEPS, buildStage } from "@/lib/live/build";
import { pageNumber } from "@/lib/pages";
import { formatUsd, pageCost } from "@/lib/prices";
import type { Comic } from "@/lib/types";
import { SuperCursor } from "./SuperCursor";

/**
 * A comic being made, shown as a little studio: the book itself filling in,
 * sheet by sheet as each one is drawn, the hero at work on the current one,
 * and (where there is room) the five steps.
 */
export function BuildLine({ comic }: { comic: Comic }) {
  const total = comic.pages.length;
  const waiting = comic.pages.filter((p) => p.status === "pending");
  const done = total - waiting.length;
  // One sheet, drawn before, on its own: that is a redraw, and it is named.
  const again = waiting.length === 1 && waiting[0].rev ? waiting[0] : null;
  const name = !again ? undefined : again.kind === "cover" ? "the cover" : again.kind === "back" ? "the back cover" : `page ${pageNumber(comic.pages, again.id)}`;
  const stage = buildStage(comic.progress, done, total, name);
  // What the drawing has cost so far, page by page and in all.
  const costs = comic.pages.map((page) => pageCost(page));
  const spent = costs.reduce((sum, c) => sum + (c?.usd ?? 0), 0);
  // A redraw of one sheet is not a new comic: no strip of sheets, no steps, one quiet line.
  // The sheet itself stays where it is, under a veil (see ../RedrawVeil.tsx).
  if (again) {
    return (
      <p className="glass pointer-events-auto flex items-center gap-2 rounded-full py-1.5 pr-3.5 pl-3 text-[12.5px]" role="status" aria-live="polite">
        <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-ink" aria-hidden />
        <span>
          Redrawing {name}
          <span className="build-dots" aria-hidden />
        </span>
      </p>
    );
  }
  return (
    <div className="pointer-events-auto flex flex-col items-center gap-1.5" role="status" aria-live="polite">
      <ol className="flex items-start gap-1" aria-label={`${done} of ${total} sheets drawn`}>
        {comic.pages.map((page, i) => {
          const src = page.status === "ready" ? pageUrl(page, 320) : undefined;
          const now = page.status === "pending" && i === comic.pages.findIndex((p) => p.status === "pending");
          const by = page.status === "ready" ? madeBy(page.artist) : null;
          const cost = costs[i];
          return (
            <li key={page.id} className="flex w-[26px] flex-col items-center gap-0.5">
              <span
                title={by ? `Drawn by ${by.label}` : page.status === "failed" ? "Could not be drawn" : "Waiting to be drawn"}
                className={`relative block h-[39px] w-[26px] overflow-hidden rounded-[2px] bg-white ring-1 transition-all duration-500 ${
                  page.status === "failed" ? "ring-accent" : now ? "build-now -translate-y-0.5 ring-ink" : "ring-line"
                }`}
              >
                {src ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a 320px thumbnail, already small
                  <img src={src} alt="" className="build-in h-full w-full object-cover" />
                ) : (
                  <span className={`block h-full w-full ${now ? "build-shimmer" : "bg-ink/5"}`} />
                )}
              </span>
              {/* What each sheet cost to draw, as it lands. */}
              <span className={`h-2.5 font-mono text-[8px] leading-none text-mute tabular-nums ${cost ? "build-in" : "opacity-0"}`}>
                {cost ? `${Math.max(1, Math.round(cost.usd * 100))}¢` : "·"}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="hidden items-end gap-2 sm:flex">
        <span className="-mb-1">
          <SuperCursor hero={stage.hero} state="rest" size={36} />
        </span>
        <ol className="flex items-center gap-1">
          {BUILD_STEPS.map((name, i) => (
            <li
              key={name}
              className={`flex h-6 items-center rounded-full px-2 font-mono text-[9.5px] uppercase tracking-[0.12em] transition-colors ${
                i < stage.step ? "bg-ink/10 text-ink" : i === stage.step ? "bg-ink text-paper" : "text-mute ring-1 ring-line"
              }`}
            >
              {i < stage.step ? "✓ " : ""}
              {name}
            </li>
          ))}
        </ol>
      </div>
      <p className="glass dither-wave flex items-center gap-2 rounded-full py-1 pr-3.5 pl-2 text-[12.5px]">
        <span className="dot-num rounded-full bg-ink/10 px-2 py-0.5 text-[14px] leading-none text-ink">
          {done}/{total}
          {spent > 0 && ` ${formatUsd(spent)}`}
        </span>
        <span>
        {stage.line}
        <span className="build-dots" aria-hidden />
        </span>
      </p>
    </div>
  );
}
