// Suiting up: everyone arrives as a dormant hero, and their first press
// anywhere on the page turns it on. That first press is only the suit-up.
// The suit then goes on piece by piece, which takes a couple of seconds.

/** How long after suiting up a tap still counts as the press that did it. */
export const SUIT_TAP_MS = 450;
/** The whole suit-up, from the first spark to the settle. */
export const SUIT_MS = 2400;
/** When the hero's name is lettered: once the last plate is on and the power lights. */
export const SUIT_NAME_AT = 1850;

/** Is this tap on the comic the suit-up (rather than a power)? `suitedAt` is null until suited. */
export function isSuitUpTap(suitedAt: number | null, now: number): boolean {
  return suitedAt === null || now - suitedAt < SUIT_TAP_MS;
}

/**
 * Is a suit-up that started at `suitAt` (0 for never) still playing? A clock
 * read a beat before it started counts: the suit has begun, it is not on yet.
 */
export function suiting(suitAt: number, now: number): boolean {
  return suitAt > 0 && now - suitAt < SUIT_MS;
}
