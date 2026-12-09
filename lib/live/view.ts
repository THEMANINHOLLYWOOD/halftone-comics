// The one view everyone in the room shares: which comic is in front and
// which way up, which comic is open and at which page. Changes are numbered
// (a Lamport count, ties broken by session) so every screen settles on the
// same latest view, whoever made it.

export interface View {
  /** The comic in front on the shelf (or the one open). */
  comic: string | null;
  /** On the shelf: front (0) or back (1) showing. */
  face: 0 | 1;
  /** The comic open for reading, if any. */
  reading: string | null;
  /** Reading: the leaf and face in view. */
  leaf: number;
  leafFace: 0 | 1;
  /** On a phone's feed: the page of the comic in view (left out anywhere else). */
  page?: number;
}

export interface Stamp {
  /** How many changes deep. */
  v: number;
  /** Who made it. */
  s: string;
}

/** Is change `a` later than change `b`? */
export function newer(a: Stamp, b: Stamp): boolean {
  return a.v > b.v || (a.v === b.v && a.s > b.s);
}

export function sameView(a: View, b: View): boolean {
  return a.comic === b.comic && a.face === b.face && a.reading === b.reading && a.leaf === b.leaf && a.leafFace === b.leafFace && (a.page ?? 0) === (b.page ?? 0);
}
