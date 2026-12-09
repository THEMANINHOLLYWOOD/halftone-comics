// The first-visit walkthrough (components/Tour.tsx) is shown once per device.
// Private browsing or a full store just means it may show again; fine.

type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "comics-tour-seen";
/** Bump to show a changed walkthrough to everyone once more. */
export const TOUR_VERSION = "2";

function local(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function tourSeen(store: Store | null = local()): boolean {
  try {
    return store?.getItem(KEY) === TOUR_VERSION;
  } catch {
    // Nothing can be remembered here: don't show it on every visit.
    return true;
  }
}

export function markTourSeen(store: Store | null = local()): void {
  try {
    store?.setItem(KEY, TOUR_VERSION);
  } catch {
    // Not remembered; fine.
  }
}
