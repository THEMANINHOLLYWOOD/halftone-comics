// Which comics are on the shelf. Clearing the shelf hides comics; it never
// deletes them: every record and drawing stays in storage, and a comic's own
// link (/c/<id>) still opens it.

/**
 * The shelf was cleared for a fresh start at this moment. Comics made before
 * it are kept but left off the shelf. Delete this date (use "") to put them
 * all back.
 */
export const SHELF_STARTS = "2026-12-01T17:54:50.000Z";

export function onShelf(createdAt: string, starts: string = SHELF_STARTS): boolean {
  return createdAt >= starts;
}

/** The comics to show: everything on the shelf, plus the one someone arrived asking for. */
export function shelfEntries<T extends { id: string; createdAt: string }>(entries: T[], also?: string): T[] {
  return entries.filter((entry) => onShelf(entry.createdAt) || entry.id === also);
}
