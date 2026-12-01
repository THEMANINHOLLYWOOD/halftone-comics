// When the file store itself is unavailable (the hosting account's storage
// was suspended for going over its plan), every read fails with the store's
// own terse error. Visitors get that explained in plain words instead, as a
// temporary outage rather than a broken site.

export const STORAGE_PAUSED = "Storage for this site is paused for now, so the comics cannot be loaded. They will be back as soon as it is switched on again.";

const SUSPENDED = /store (is|has been) (blocked|suspended)|failed to fetch blob: 403|blob.*\b(suspended|blocked)\b/i;

/** What to tell the browser about a failure, and with which status. */
export function explainFailure(error: unknown, status = 500): { message: string; status: number } {
  const message = error instanceof Error ? error.message : String(error);
  if (SUSPENDED.test(message)) return { message: STORAGE_PAUSED, status: 503 };
  return { message, status };
}
