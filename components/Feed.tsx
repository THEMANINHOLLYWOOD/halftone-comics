"use client";

import { useEffect, useRef, useState } from "react";
import { madeBy } from "@/lib/artists";
import { pageLabel } from "@/lib/client";
import { getEra } from "@/lib/eras";
import { filmUrl } from "@/lib/film";
import type { Comic, ComicPage } from "@/lib/types";
import { BuildLine } from "./live/BuildLine";
import { formatUsd, pageCost } from "@/lib/prices";
import { IconClose, IconCompare, IconEdit, IconFilm, IconMore, IconRead, IconShare } from "./icons";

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
  /** Show the walkthrough again. */
  onTour(): void;
  /** Taken somewhere (going with someone): this comic, this page. A new `n` is a new trip. */
  goto?: { id: string; page: number; n: number } | null;
  /** The page of the comic in view, as it changes. */
  onPage?: (id: string, page: number) => void;
}

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em]";
const pill =
  "pointer-events-auto grid h-11 w-11 shrink-0 place-items-center glass rounded-full text-ink transition-transform active:scale-90";

/**
 * Every comic on one page, for phones: swipe up and down from comic to comic,
 * left and right through the one you are on. Nothing to open and nothing to
 * close. A tap shows or hides what little there is around the pages.
 *
 * Both directions are the browser's own scroll snapping, so a swipe is never
 * fought over: the vertical list holds rows that scroll sideways, and the
 * phone decides which way a finger is going, as it does in any feed.
 */
export function Feed({ comics, startId, onCurrent, onShare, onEdit, canEdit, onBook, hasTwin, onCompare, onTour, goto, onPage }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(() => Math.max(0, comics.findIndex((c) => c.id === startId)));
  const [chrome, setChrome] = useState(true);
  const [pageAt, setPageAt] = useState<Record<string, number>>({});
  // The one comic whose "more" sheet is open, if any.
  const [menuId, setMenuId] = useState<string | null>(null);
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

  // Going with someone: straight to their comic and page, no scrolling past the ones between.
  const tripN = goto?.n ?? 0;
  useEffect(() => {
    if (!goto || !list.current) return;
    const at = comics.findIndex((c) => c.id === goto.id);
    if (at < 0) return;
    list.current.scrollTo({ top: at * list.current.clientHeight, behavior: "instant" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripN]);

  const now = comics[current];
  const menu = menuId ? comics.find((c) => c.id === menuId) : undefined;
  useEffect(() => {
    if (now) onCurrent(now.id);
    // Only when the comic in view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now?.id]);
  const nowPage = now ? (pageAt[now.id] ?? 0) : 0;
  useEffect(() => {
    if (now) onPage?.(now.id, nowPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now?.id, nowPage]);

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
          onMore={() => setMenuId(comic.id)}
          jump={goto && goto.id === comic.id ? goto : undefined}
        />
      ))}
      {menu && (
        <MoreSheet
          comic={menu}
          page={pageAt[menu.id] ?? 0}
          onClose={() => setMenuId(null)}
          onBook={menu.pages.some((p) => p.kind === "page") ? () => onBook(menu, pageAt[menu.id] ?? 0) : undefined}
          onCompare={hasTwin(menu) ? () => onCompare(menu, pageAt[menu.id] ?? 0) : undefined}
          onTour={onTour}
        />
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
  onMore(): void;
  /** Taken to a page of this comic (going with someone). */
  jump?: { page: number; n: number };
}

/**
 * One comic, filling the phone. Under it, one line: the title, and three
 * buttons (share, more, edit). Everything else is one tap away in the more
 * sheet. Nothing sits on the art: the picture is fitted into the space the
 * line leaves, never under it.
 */
function FeedRow({ comic, index, near, chrome, page, onTap, onPage, onShare, onEdit, onMore, jump }: RowProps) {
  const strip = useRef<HTMLDivElement>(null);
  const pages = comic.pages;
  const shown: ComicPage | undefined = pages[page];
  const by = madeBy(shown?.status === "ready" ? (shown.artist ?? comic.artist) : comic.artist);
  const cost = shown ? pageCost(shown) : null;
  const busy = comic.status === "generating";

  const jumpN = jump?.n ?? 0;
  useEffect(() => {
    const el = strip.current;
    if (!jump || !el) return;
    const to = Math.max(0, Math.min(pages.length - 1, jump.page));
    el.scrollTo({ left: to * el.clientWidth, behavior: "instant" });
    onPage(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpN]);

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
          <div
            key={p.id}
            className={`relative grid h-full w-full shrink-0 snap-center place-items-center [perspective:1100px] px-2 pt-[calc(env(safe-area-inset-top)+3.75rem)] ${
              busy ? "pb-[calc(env(safe-area-inset-bottom)+14rem)]" : "pb-[calc(env(safe-area-inset-bottom)+8.25rem)]"
            }`}
          >
            <Sheet page={p} load={near && Math.abs(i - page) <= 1} label={`${comic.title}, ${pageLabel(comic, p).toLowerCase()}`} />
          </div>
        ))}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {busy && <BuildLine comic={comic} />}
        <div className={`flex w-full flex-col gap-1.5 transition-opacity duration-200 ${chrome ? "opacity-100" : "opacity-0"}`}>
          {/* The whole title, on its own line and up to two: never cut short. */}
          <h2 className="text-left font-display text-[19px] leading-[1.1] tracking-wide text-balance uppercase">{comic.title}</h2>
          <div className="flex items-center gap-3">
            <p className={`${quiet} min-w-0 flex-1 truncate text-left text-[9.5px] text-mute`}>
              {[by?.label, cost ? `${cost.estimated ? "~" : ""}${formatUsd(cost.usd)}` : null].filter(Boolean).join(" · ") || `No. ${comic.issue ?? 1}`}
            </p>
            {chrome && (
              <div className="flex shrink-0 items-center gap-1.5">
                {!busy && comic.status !== "failed" && (
                  <button type="button" onClick={onShare} aria-label="Share" title="Share" className={pill}>
                    <IconShare size={18} />
                  </button>
                )}
                <button type="button" onClick={onMore} aria-label="More" title="More" className={pill}>
                  <IconMore size={18} />
                </button>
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
        <div className="flex h-2 items-center gap-1" aria-label={`Page ${page + 1} of ${pages.length}`}>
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

/** Everything that is not share or edit, one tap away: a sheet from the bottom. */
function MoreSheet({
  comic,
  page,
  onClose,
  onBook,
  onCompare,
  onTour,
}: {
  comic: Comic;
  page: number;
  onClose(): void;
  onBook?: () => void;
  onCompare?: () => void;
  onTour(): void;
}) {
  const film = comic.status === "ready" ? filmUrl(comic) : null;
  const shown = comic.pages[page];
  const by = madeBy(shown?.status === "ready" ? (shown.artist ?? comic.artist) : comic.artist);
  const cost = shown ? pageCost(shown) : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const row = "flex h-12 w-full items-center gap-3 rounded-2xl px-3 text-left text-[15px] text-ink transition-colors active:bg-ink/5";
  const then = (act?: () => void) => () => {
    onClose();
    act?.();
  };

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal aria-label={`More for ${comic.title}`}>
      <div className="more-scrim absolute inset-0 bg-ink/20" onClick={onClose} />
      <div className="more-sheet glass-panel absolute inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] rounded-[28px] p-2">
        <div className="flex items-start gap-3 px-3 pt-2 pb-2">
          <div className="min-w-0 flex-1">
            <p className="font-display text-[19px] leading-[1.1] tracking-wide text-balance uppercase">{comic.title}</p>
            <p className={`${quiet} mt-1 text-[9.5px] text-mute`}>
              {getEra(comic.era).name} · No. {comic.issue ?? 1} · {pageLabel(comic, shown)}
              {by ? ` · ${by.label}` : ""}
              {cost ? ` · ${cost.estimated ? "~" : ""}${formatUsd(cost.usd)}` : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-mute active:bg-ink/5">
            <IconClose size={18} />
          </button>
        </div>
        {onCompare && (
          <button type="button" onClick={then(onCompare)} className={row}>
            <IconCompare size={19} />
            Compare the two versions
          </button>
        )}
        {onBook && (
          <button type="button" onClick={then(onBook)} className={row}>
            <IconRead size={19} />
            Read it as a book
          </button>
        )}
        {film && (
          <a href={`${film}&download=1`} download onClick={onClose} className={row}>
            <IconFilm size={19} />
            Save as a video
          </a>
        )}
        <button type="button" onClick={then(onTour)} className={`${row} text-mute`}>
          <span aria-hidden className="grid h-[19px] w-[19px] place-items-center rounded-full text-[11px] font-semibold ring-[1.6px] ring-current">
            ?
          </span>
          Show me around
        </button>
      </div>
    </div>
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
          className={`max-h-full max-w-full rounded-[3px] object-contain shadow-[0_2px_4px_rgb(0_0_0/0.12),0_18px_40px_-20px_rgb(0_0_0/0.55)] transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
        />
      ) : (
        <div className={`aspect-[2/3] max-h-full w-full max-w-[min(100%,calc((100dvh-12rem)*2/3))] rounded-[3px] ${page.status === "pending" ? "build-shimmer" : page.status === "failed" ? "bg-accent/10" : "bg-ink/5"}`}>
          {page.status === "failed" && <p className="grid h-full place-items-center px-6 text-center text-[13px] text-accent">{page.error ?? "This page could not be drawn."}</p>}
        </div>
      )}
    </div>
  );
}
