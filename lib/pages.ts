// How a comic's sheets are numbered and kept in step with its script.
//
// A story page's number is its place in the book, not what its id says: ids
// are only names for files and are never reused, so pages can be removed and
// added without one page's drawings turning up under another's address.
// The script's pages line up with the story pages one for one, in order.

import type { ComicPage, ComicScript } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

/** The number in a story page's id. */
const idNumber = (id: string) => Number(id.split("-")[1]) || 0;

/** Where a story page falls in the book: 1 for the first. The covers (and strangers) are 0. */
export function pageNumber(pages: ComicPage[], pageId: string): number {
  let n = 0;
  for (const page of pages) {
    if (page.kind !== "page") continue;
    n += 1;
    if (page.id === pageId) return n;
  }
  return 0;
}

/** The highest id among the story pages. */
export function highestPageId(pages: ComicPage[]): number {
  return pages.reduce((n, p) => (p.kind === "page" ? Math.max(n, idNumber(p.id)) : n), 0);
}

/**
 * New story pages, placed before the back cover. Their ids carry on from the
 * highest one in use, or from `seq` (the highest ever used) when that is higher.
 */
export function appendPages(pages: ComicPage[], summaries: string[], seq = 0): ComicPage[] {
  const last = Math.max(seq, highestPageId(pages));
  const fresh = summaries.map(
    (summary, i): ComicPage => ({ id: `page-${pad(last + i + 1)}`, kind: "page", status: "pending", caption: summary }),
  );
  const back = pages.findIndex((p) => p.kind === "back");
  return back < 0 ? [...pages, ...fresh] : [...pages.slice(0, back), ...fresh, ...pages.slice(back)];
}

/** The comic without one story page (and without that page's script), or null when it cannot go. */
export function withoutPage(
  pages: ComicPage[],
  script: ComicScript,
  pageId: string,
): { pages: ComicPage[]; script: ComicScript; removed: ComicPage } | null {
  const number = pageNumber(pages, pageId);
  const removed = pages.find((p) => p.id === pageId);
  if (!number || !removed) return null;
  return {
    pages: pages.filter((p) => p.id !== pageId),
    script: { ...script, pages: script.pages.filter((_, i) => i !== number - 1) },
    removed,
  };
}
