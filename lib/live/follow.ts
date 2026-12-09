// Following someone: tap their cursor (or their face) and your screen goes
// where theirs is, and keeps going with them, like walking into their room.
// It needs nobody's yes, and it is one way: they keep their own screen.
// Linking screens (lib/live/party.ts) is the two-way kind.

import type { View } from "./view";

/** The comic someone is in: the one open, else the one in front on the shelf. */
export function roomOf(view: View | null | undefined): string | null {
  return view ? (view.reading ?? view.comic) : null;
}

/**
 * Are two screens at the same spot, as far as both can show it? A page on the
 * feed only counts when both are on the feed; a book's leaf only when both are
 * reading.
 */
export function sameSpot(a: View, b: View): boolean {
  if (a.reading !== b.reading) return false;
  if (a.reading) return a.leaf === b.leaf;
  if (a.comic !== b.comic) return false;
  if (a.page !== undefined && b.page !== undefined) return a.page === b.page;
  return true;
}

/** Everyone in the same comic as you (not you). */
export function withYou<P extends { at: View | null }>(peers: P[], mine: View | null): P[] {
  const here = roomOf(mine);
  if (!here) return [];
  return peers.filter((p) => roomOf(p.at) === here);
}

/** How long after being taken somewhere your own screen settles, before a change counts as yours. */
export const SETTLE_MS = 1500;

/**
 * Did you move off on your own while following? Only once your screen has had
 * time to settle where you were taken, and only to somewhere other than there.
 */
export function wandered(mine: View, taken: View | null, takenAt: number, now: number): boolean {
  if (!taken || now - takenAt < SETTLE_MS) return false;
  return !sameSpot(mine, taken);
}
