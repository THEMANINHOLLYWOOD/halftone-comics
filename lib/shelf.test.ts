import { expect, test } from "vitest";
import { onShelf, SHELF_STARTS, shelfEntries } from "./shelf";

test("the shelf was cleared on the first of December 2026", () => {
  expect(SHELF_STARTS).toBe("2026-12-01T17:54:50.000Z");
});

test("comics made before the shelf was cleared are left off it; later ones are on", () => {
  expect(onShelf("2026-11-30T23:59:59.000Z")).toBe(false);
  expect(onShelf("2026-12-01T17:54:49.999Z")).toBe(false);
  expect(onShelf("2026-12-01T17:54:50.000Z")).toBe(true);
  expect(onShelf("2027-01-01T00:00:00.000Z")).toBe(true);
});

test("a comic someone came for by its own link is shown even when it is off the shelf", () => {
  const entries = [
    { id: "new-one", createdAt: "2026-12-02T10:00:00.000Z" },
    { id: "old-one", createdAt: "2026-11-20T10:00:00.000Z" },
    { id: "older", createdAt: "2026-11-10T10:00:00.000Z" },
  ];
  expect(shelfEntries(entries).map((e) => e.id)).toEqual(["new-one"]);
  expect(shelfEntries(entries, "old-one").map((e) => e.id)).toEqual(["new-one", "old-one"]);
  expect(shelfEntries(entries, "nobody").map((e) => e.id)).toEqual(["new-one"]);
});
