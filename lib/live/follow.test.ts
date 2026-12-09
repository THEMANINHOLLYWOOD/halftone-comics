import { describe, expect, it } from "vitest";
import { roomOf, sameSpot, wandered, withYou, SETTLE_MS } from "./follow";
import type { View } from "./view";

const shelf = (comic: string, page?: number): View => ({ comic, face: 0, reading: null, leaf: 0, leafFace: 0, ...(page === undefined ? {} : { page }) });
const book = (comic: string, leaf: number): View => ({ comic, face: 0, reading: comic, leaf, leafFace: 0 });

describe("following someone", () => {
  it("knows which comic a screen is in", () => {
    expect(roomOf(shelf("a"))).toBe("a");
    expect(roomOf(book("b", 3))).toBe("b");
    expect(roomOf(null)).toBeNull();
  });

  it("compares spots only as far as both screens can show them", () => {
    expect(sameSpot(shelf("a", 2), shelf("a", 2))).toBe(true);
    expect(sameSpot(shelf("a", 2), shelf("a", 3))).toBe(false);
    // A computer has no feed page: the comic is enough.
    expect(sameSpot(shelf("a", 2), shelf("a"))).toBe(true);
    expect(sameSpot(shelf("a"), shelf("b"))).toBe(false);
    expect(sameSpot(book("a", 1), book("a", 1))).toBe(true);
    expect(sameSpot(book("a", 1), book("a", 2))).toBe(false);
    expect(sameSpot(book("a", 1), shelf("a"))).toBe(false);
  });

  it("finds who is in the same comic as you", () => {
    const peers = [
      { s: "1", at: shelf("a", 4) },
      { s: "2", at: book("a", 2) },
      { s: "3", at: shelf("b") },
      { s: "4", at: null },
    ];
    expect(withYou(peers, shelf("a")).map((p) => p.s)).toEqual(["1", "2"]);
    expect(withYou(peers, null)).toEqual([]);
  });

  it("only counts a move as yours once the screen has settled", () => {
    const taken = shelf("a", 1);
    expect(wandered(shelf("b"), taken, 0, SETTLE_MS - 1)).toBe(false);
    expect(wandered(shelf("b"), taken, 0, SETTLE_MS + 1)).toBe(true);
    expect(wandered(shelf("a", 1), taken, 0, SETTLE_MS + 1)).toBe(false);
    expect(wandered(shelf("b"), null, 0, 1e6)).toBe(false);
  });
});
