"use client";

import type { Ref } from "react";
import { madeBy } from "@/lib/artists";
import { pageLabel } from "@/lib/client";
import { styleOf } from "@/lib/style-shape";
import { formatUsd, pageCost } from "@/lib/prices";
import type { Comic, ComicPage } from "@/lib/types";
import { BuildLine } from "./live/BuildLine";
import { IconCompare, IconEdit, IconFilm, IconFlip, IconNext, IconPrev, IconSave, IconShare, IconView } from "./icons";

interface Props {
  ref?: Ref<HTMLElement>;
  comic: Comic;
  page: ComicPage | undefined;
  reading: boolean;
  notice: string | null;
  canPrev: boolean;
  canNext: boolean;
  onPrev(): void;
  onNext(): void;
  onFlip(): void;
  onView?: () => void;
  saveHref?: string;
  /** The comic's own looping film (lib/film.ts), to save and post. */
  filmHref?: string;
  onShare(): void;
  /** Draw the eye to Share: the visitor's own comic just finished. */
  shareGlow: boolean;
  /** Reading a two-page spread: which open page the actions are for. */
  spread?: { left: string; right: string; side: 0 | 1; onSide(side: 0 | 1): void };
  /** Open the editor on this page: redraw it, change its words, add pages. */
  onEdit?: () => void;
  /** Lay this comic over its twin (the other model's version), page by page. */
  onCompare?: () => void;
  /** The editor is open (beside the comic): the page actions are in it. */
  editing: boolean;
  /** Some sheets failed: draw them again. */
  onRetry?: () => void;
  removing: boolean;
  onConfirmRemove(): void;
  onCancelRemove(): void;
  /** Space on the right taken by a docked panel, so everything stays centred under the comic. */
  right?: number;
  /** The tick scrubber: one entry per sheet (or per comic on the shelf). */
  ticks: string[];
  current: number;
  onTick(index: number): void;
}

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em]";
const icon =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-ink/10 disabled:pointer-events-none disabled:opacity-25";

export function SheetControls({ ref, ...props }: Props) {
  const { comic, page, reading, notice } = props;
  const era = styleOf(comic);
  const busy = comic.status === "generating";
  // Who drew what is showing: the page's own model once drawn, else the comic's.
  const by = madeBy(page?.artist ?? comic.artist);
  const fellBack = page?.fallback ? madeBy(page.fallback.from) : null;

  return (
    <footer
      ref={ref}
      style={{ right: props.right ?? 0 }}
      className="pointer-events-none absolute bottom-0 left-0 z-10 flex flex-col items-center gap-1.5 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center sm:gap-2 sm:px-6 sm:pb-5"
    >
      {notice && (
        <p className="pointer-events-auto max-w-md text-[12.5px] text-accent" role="status">
          {notice}
        </p>
      )}

      <div className="w-full max-w-xl">
        <h1 className="font-display text-[18px] leading-[1.1] tracking-wide text-balance uppercase sm:text-[22px]">
          {comic.title}
        </h1>
        {props.spread ? (
          // Two pages open: one label for the spread, and two small numbers to say which one the buttons act on.
          <p className={`${quiet} mt-0.5 flex items-center justify-center gap-1 text-mute`}>
            <span className="truncate">
              {era.name} · No. {comic.issue ?? 1} · {spreadWord(props.spread.left, props.spread.right)}
            </span>
            <span className="flex items-center rounded-full bg-ink/5 p-0.5" role="group" aria-label="Which open page">
              {([0, 1] as const).map((side) => {
                const label = side === 0 ? props.spread!.left : props.spread!.right;
                return (
                  <button
                    key={side}
                    type="button"
                    aria-pressed={props.spread!.side === side}
                    aria-label={label}
                    title={label}
                    onClick={() => props.spread!.onSide(side)}
                    className={`pointer-events-auto h-6 min-w-6 rounded-full px-1.5 tabular-nums transition-colors ${props.spread!.side === side ? "bg-ink text-paper" : "hover:text-ink"}`}
                  >
                    {shortPage(label)}
                  </button>
                );
              })}
            </span>
            {ofTotal(props.spread.left, props.spread.right) && <span>{ofTotal(props.spread.left, props.spread.right)}</span>}
          </p>
        ) : (
          <p className={`${quiet} mt-0.5 truncate text-mute`}>
            {era.name} · No. {comic.issue ?? 1} · {pageLabel(comic, page)}
            {by && <ModelTag label={by.label} />}
            <CostTag page={page} />
          </p>
        )}
        {fellBack && by && fellBack.label !== by.label && (
          <p className="mt-0.5 text-[12px] leading-snug text-mute" title={page?.fallback?.reason}>
            {fellBack.label} couldn&apos;t draw this page, so {by.label} did.
          </p>
        )}
      </div>

      {busy && <BuildLine comic={comic} />}
      {comic.status === "failed" && (
        <p className="line-clamp-2 max-w-md text-[12.5px] leading-snug text-accent" role="alert">
          {comic.error ?? "This comic could not be made."}
        </p>
      )}
      {comic.status !== "failed" && page?.status === "failed" && (
        <p className="line-clamp-2 max-w-md text-[12.5px] leading-snug text-accent" role="alert">
          {page.error ?? "This page could not be drawn."}
        </p>
      )}

      {props.onRetry && !props.removing && (
        <button
          type="button"
          onClick={props.onRetry}
          className="pointer-events-auto flex h-10 items-center gap-2 glass-cta rounded-full px-4 text-[13px] font-medium transition-transform hover:scale-[1.03] active:scale-95"
        >
          Draw the missing pages
        </button>
      )}

      {props.removing ? (
        <div className="glass pointer-events-auto flex items-center justify-center gap-2 rounded-full py-1 pl-3 pr-1">
          <span className={`${quiet} px-2 text-ink`}>Remove this comic?</span>
          <button
            type="button"
            onClick={props.onConfirmRemove}
            className={`${quiet} h-11 rounded-full px-4 text-accent hover:bg-accent/10`}
          >
            Remove
          </button>
          <button type="button" onClick={props.onCancelRemove} className={`${quiet} h-11 rounded-full px-4 text-mute hover:bg-ink/10`}>
            Keep
          </button>
        </div>
      ) : (
        <div className="glass pointer-events-auto flex items-center justify-center gap-0.5 rounded-full p-1 sm:gap-1">
          <button type="button" onClick={props.onPrev} disabled={!props.canPrev} aria-label="Previous" title="Previous" className={icon}>
            <IconPrev />
          </button>
          {!reading && (
            <button type="button" onClick={props.onFlip} aria-label="Flip" title="Flip" className={icon}>
              <IconFlip />
            </button>
          )}
          {props.onView && (
            <button type="button" onClick={props.onView} aria-label="View full size" title="View full size" className={icon}>
              <IconView />
            </button>
          )}
          {props.saveHref && (
            <a href={props.saveHref} download aria-label="Save this page" title="Save this page" className={icon}>
              <IconSave />
            </a>
          )}
          {props.filmHref && !busy && (
            // Where there is room for it: on a phone the row is full.
            <span className="hidden sm:inline-flex">
              <a href={props.filmHref} download aria-label="Save this comic as a looping video" title="Save this comic as a looping video" className={icon}>
                <IconFilm />
              </a>
            </span>
          )}
          {!busy && comic.status !== "failed" && (
            <button
              type="button"
              onClick={props.onShare}
              aria-label="Share"
              title="Share"
              className={`${icon} ${props.shareGlow ? "share-glow" : ""}`}
            >
              <IconShare />
            </button>
          )}
          {props.onCompare && !props.editing && (
            <button type="button" onClick={props.onCompare} aria-label="Compare the two versions" title="Compare the two versions, page by page" className={icon}>
              <IconCompare />
            </button>
          )}
          {props.onEdit && !props.editing && (
            <button
              type="button"
              onClick={props.onEdit}
              title="Redraw this page, change its words, add pages"
              className="mx-1 flex h-10 shrink-0 items-center gap-1.5 glass-cta rounded-full pr-4 pl-3 text-[13px] font-medium transition-transform hover:scale-[1.04] active:scale-95"
            >
              <IconEdit size={17} />
              Edit
            </button>
          )}
          <button type="button" onClick={props.onNext} disabled={!props.canNext} aria-label="Next" title="Next" className={icon}>
            <IconNext />
          </button>
        </div>
      )}

      <nav
        aria-label={reading ? "Sheets in this comic" : "Comics"}
        className="pointer-events-auto flex h-5 max-w-full items-end justify-center overflow-hidden"
      >
        {props.ticks.map((label, i) => (
          <button
            key={`${i}-${label}`}
            type="button"
            aria-label={label}
            aria-current={i === props.current}
            onClick={() => props.onTick(i)}
            className="group flex h-5 shrink-0 items-end justify-center"
            style={{ width: props.ticks.length > 50 ? 4 : 6 }}
          >
            <span
              className={`w-px transition-all ${i === props.current ? "h-3.5 bg-ink" : "h-2 bg-ink/25 group-hover:h-3 group-hover:bg-ink/60"}`}
            />
          </button>
        ))}
      </nav>
    </footer>
  );
}

/** What drawing a page cost, small and quiet: "$0.07" (with a "~" where it is only an estimate). */
export function CostTag({ page, className = "" }: { page: ComicPage | undefined; className?: string }) {
  const cost = page ? pageCost(page) : null;
  if (!cost) return null;
  return (
    <span
      className={`ml-1.5 inline-flex h-4 items-center align-[1px] text-[9.5px] tracking-[0.08em] text-mute tabular-nums ${className}`}
      title={cost.estimated ? "About what drawing this page cost (an estimate from list prices)" : "What drawing this page cost (from list prices)"}
    >
      {cost.estimated ? "~" : ""}
      {formatUsd(cost.usd)}
    </span>
  );
}

/** A small, quiet tag saying which house drew this. */
export function ModelTag({ label }: { label: string }) {
  return (
    <span className="ml-1.5 inline-flex h-4 items-center rounded-full px-1.5 align-[1px] text-[9px] tracking-[0.12em] text-mute ring-1 ring-line" title={`Drawn by ${label}`}>
      {label}
    </span>
  );
}

/** "Page 3 of 8" → "3"; "Cover" and "Back cover" stay words. */
export function shortPage(label: string): string {
  const m = /^Page (\d+) of \d+$/.exec(label);
  return m ? m[1] : label === "Back cover" ? "Back" : label;
}

/** "of 8", when either open page is a numbered one. */
export function ofTotal(left: string, right: string): string {
  const m = /of (\d+)$/.exec(left) ?? /of (\d+)$/.exec(right);
  return m ? `of ${m[1]}` : "";
}

/** The word before the two numbers: "Pages" for two numbered pages, else nothing. */
export function spreadWord(left: string, right: string): string {
  return /^Page \d/.test(left) && /^Page \d/.test(right) ? "Pages" : "Open";
}
