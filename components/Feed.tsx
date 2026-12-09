"use client";

import { useEffect, useRef, useState } from "react";
import { madeBy } from "@/lib/artists";
import { pageLabel } from "@/lib/client";
import { getEra } from "@/lib/eras";
import { filmUrl } from "@/lib/film";
import type { Comic, ComicPage } from "@/lib/types";
import { BuildLine } from "./live/BuildLine";
import { IconCompare, IconEdit, IconFilm, IconRead, IconShare } from "./icons";
import { CostTag, ModelTag } from "./SheetControls";

interface Props {
  comics: Comic[];
  /** The comic to start on (the one last looked at). */
  startId: string | null;
  onCurrent(id: string): void;
  onShare(comic: Comic): void;
  /** Open the editor on this comic, at this page. */
  onEdit(comic: Comic, pageIndex: number): void;
  /** Whether a comic can be changed here at all (older classics cannot). */
  canEdit(comic: Comic): boolean;
  /** Leave the feed for the turning-pages book (comics with story pages only). */
  onBook(comic: Comic, pageIndex: number): void;
  /** Whether this comic was made alongside a twin by the other model. */
  hasTwin(comic: Comic): boolean;
  /** Lay it over its twin, page by page, from this page. */
  onCompare(comic: Comic, pageIndex: number): void;
}

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em]";
const pill =
  "pointer-events-auto grid h-11 w-11 place-items-center glass rounded-full text-ink transition-transform active:scale-90";

/**
 * Every comic on one page, for phones: swipe up and down from comic to comic,
 * left and right through the one you are on. Nothing to open and nothing to
 * close. A tap shows or hides what little there is around the pages.
 *
 * Both directions are the browser's own scroll snapping, so a swipe is never
 * fought over: the vertical list holds rows that scroll sideways, and the
 * phone decides which way a finger is going, as it does in any feed.
 */
export function Feed({ comics, startId, onCurrent, onShare, onEdit, canEdit, onBook, hasTwin, onCompare }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(() => Math.max(0, comics.findIndex((c) => c.id === startId)));
  const [chrome, setChrome] = useState(true);
  const [pageAt, setPageAt] = useState<Record<string, number>>({});
  const started = useRef(false);

  // Land on the comic last looked at, once.
  useEffect(() => {
    if (started.current || !list.current) return;
    started.current = true;
    const at = Math.max(0, comics.findIndex((c) => c.id === startId));
    list.current.scrollTo({ top: at * list.current.clientHeight, behavior: "instant" });
  }, [comics, startId]);

  // Which comic fills the screen: the one whose row is most in view.
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > 0.6) {
            const i = Number((entry.target as HTMLElement).dataset.index);
            setCurrent(i);
          }
        }
      },
      { root, threshold: [0.6] },
    );
    for (const row of root.querySelectorAll("[data-index]")) seen.observe(row);
    return () => seen.disconnect();
  }, [comics.length]);

  const now = comics[current];
  useEffect(() => {
    if (now) onCurrent(now.id);
    // Only when the comic in view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now?.id]);

  return (
    <div
      ref={list}
      className="feed absolute inset-0 z-20 snap-y snap-mandatory overflow-y-auto overscroll-contain bg-stage [scrollbar-width:none]"
      aria-label="All comics. Swipe up or down for the next comic, sideways to read it."
    >
      {comics.map((comic, i) => (
        <FeedRow
          key={comic.id}
          comic={comic}
          index={i}
          // Pictures load for the comic in view and the ones either side of it.
          near={Math.abs(i - current) <= 1}
          chrome={chrome}
          onTap={() => setChrome((v) => !v)}
          onPage={(p) => setPageAt((at) => (at[comic.id] === p ? at : { ...at, [comic.id]: p }))}
          page={pageAt[comic.id] ?? 0}
          onShare={() => onShare(comic)}
          onEdit={canEdit(comic) ? () => onEdit(comic, pageAt[comic.id] ?? 0) : undefined}
          onBook={comic.pages.some((p) => p.kind === "page") ? () => onBook(comic, pageAt[comic.id] ?? 0) : undefined}
          onCompare={hasTwin(comic) ? () => onCompare(comic, pageAt[comic.id] ?? 0) : undefined}
        />
      ))}
      {chrome && comics.length > 1 && current === 0 && (
        <p className={`${quiet} pointer-events-none fixed inset-x-0 bottom-[max(11rem,calc(env(safe-area-inset-bottom)+10.5rem))] z-10 text-center text-mute feed-hint`}>
          Swipe up for the next comic
        </p>
      )}
    </div>
  );
}

interface RowProps {
  comic: Comic;
  index: number;
  near: boolean;
  chrome: boolean;
  page: number;
  onTap(): void;
  onPage(index: number): void;
  onShare(): void;
  onEdit?: () => void;
  onBook?: () => void;
  onCompare?: () => void;
}

function FeedRow({ comic, index, near, chrome, page, onTap, onPage, onShare, onEdit, onBook, onCompare }: RowProps) {
  const strip = useRef<HTMLDivElement>(null);
  const pages = comic.pages;
  const shown: ComicPage | undefined = pages[page];
  const by = madeBy(shown?.status === "ready" ? (shown.artist ?? comic.artist) : comic.artist);
  const busy = comic.status === "generating";
  const film = comic.status === "ready" ? filmUrl(comic) : null;

  const onScroll = () => {
    const el = strip.current;
    if (!el) return;
    onPage(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)));
  };

  return (
    <section data-index={index} className="portal-row relative h-dvh w-full snap-start snap-always" aria-label={comic.title}>
      <div
        ref={strip}
        onScroll={onScroll}
        onClick={onTap}
        className="portal-y flex h-full w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]"
      >
        {pages.map((p, i) => (
          <div key={p.id} className="relative grid h-full w-full shrink-0 snap-center place-items-center [perspective:1100px] px-3 pt-[calc(env(safe-area-inset-top)+3.75rem)] pb-[calc(env(safe-area-inset-bottom)+10rem)]">
            <Sheet page={p} load={near && Math.abs(i - page) <= 1} label={`${comic.title}, ${pageLabel(comic, p).toLowerCase()}`} />
          </div>
        ))}
      </div>

      {/* The page count is always there; the rest comes and goes with a tap. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
        {busy && <BuildLine comic={comic} />}
        <div className={`flex w-full flex-col gap-1.5 transition-opacity duration-200 ${chrome ? "opacity-100" : "opacity-0"}`}>
          {/* The title gets the whole width, so a long one still reads. */}
          <div className="flex items-end justify-between gap-3">
            <h2 className="line-clamp-2 min-w-0 text-left font-display text-[21px] leading-tight uppercase tracking-wide">{comic.title}</h2>
            {/* The issue number, on a dot-matrix board. */}
            <span aria-hidden className="dot-num shrink-0 text-[26px] leading-[0.9] text-ink/90">{String(comic.issue ?? 1).padStart(2, "0")}</span>
          </div>
          <p className={`${quiet} w-full truncate text-left text-mute`}>
            {getEra(comic.era).name} · No. {comic.issue ?? 1}
            {by && <ModelTag label={by.label} />}
            <CostTag page={shown} />
          </p>
          <div className="flex w-full items-center gap-3">
          {chrome && (
            <div className="flex shrink-0 items-center gap-1.5">
              {film && (
                <a href={`${film}&download=1`} download aria-label="Save this comic as a looping video" title="Save as a video" className={pill}>
                  <IconFilm size={18} />
                </a>
              )}
              {!busy && comic.status !== "failed" && (
                <button type="button" onClick={onShare} aria-label="Share" title="Share" className={pill}>
                  <IconShare size={18} />
                </button>
              )}
              {onBook && (
                <button type="button" onClick={onBook} aria-label="Read it as a book, turning pages" title="Read as a book" className={pill}>
                  <IconRead size={18} />
                </button>
              )}
              {onCompare && (
                <button
                  type="button"
                  onClick={onCompare}
                  title="Lay the two versions over each other, page by page"
                  className="pointer-events-auto flex h-11 items-center gap-1.5 glass rounded-full pr-3.5 pl-3 text-[13px] text-ink transition-transform active:scale-95"
                >
                  <IconCompare size={17} />
                  Compare
                </button>
              )}
              {onEdit && (
                <button
                  type="button"
                  onClick={onEdit}
                  className="pointer-events-auto flex h-11 items-center gap-1.5 glass-cta rounded-full pr-4 pl-3 text-[13px] font-medium transition-transform active:scale-95"
                >
                  <IconEdit size={17} />
                  Edit
                </button>
              )}
            </div>
          )}
          </div>
        </div>
        <div className="flex h-3 items-center gap-1" aria-label={`Page ${page + 1} of ${pages.length}`}>
          {pages.map((p, i) => (
            <span
              key={p.id}
              className={`h-1 rounded-full transition-all ${i === page ? "w-4 bg-ink" : p.status === "ready" ? "w-1 bg-ink/30" : p.status === "failed" ? "w-1 bg-accent" : "w-1 bg-ink/10"}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

/** One sheet, fitted to the screen. Far-away sheets keep their place but load nothing. */
function Sheet({ page, load, label }: { page: ComicPage; load: boolean; label: string }) {
  const [loaded, setLoaded] = useState(false);
  const ready = page.status === "ready" && page.urls;
  return (
    <div className="portal-x relative flex h-full w-full items-center justify-center">
      {ready && load ? (
        // eslint-disable-next-line @next/next/no-img-element -- stored at fixed widths already; srcset picks one
        <img
          src={page.urls!.w640}
          srcSet={`${page.urls!.w640} 640w, ${page.urls!.w1280} 1280w`}
          sizes="100vw"
          alt={label}
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          className={`max-h-full max-w-full rounded-[3px] object-contain shadow-[0_0_0_1px_rgb(255_255_255/0.06),0_2px_4px_rgb(0_0_0/0.5),0_30px_60px_-24px_rgb(0_0_0/0.95)] transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
        />
      ) : (
        <div className={`aspect-[2/3] max-h-full w-full max-w-[min(100%,calc((100dvh-11rem)*2/3))] rounded-[3px] ${page.status === "pending" ? "build-shimmer" : page.status === "failed" ? "bg-accent/10" : "bg-ink/5"}`}>
          {page.status === "failed" && <p className="grid h-full place-items-center px-6 text-center text-[13px] text-accent">{page.error ?? "This page could not be drawn."}</p>}
        </div>
      )}
    </div>
  );
}
