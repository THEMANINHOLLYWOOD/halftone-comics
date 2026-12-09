import { describe, expect, it } from "vitest";
import { markTourSeen, tourSeen } from "./tour";

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe("tour", () => {
  it("shows once per device", () => {
    const store = memory();
    expect(tourSeen(store)).toBe(false);
    markTourSeen(store);
    expect(tourSeen(store)).toBe(true);
  });

  it("does not show on every visit where nothing can be stored", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(tourSeen(broken)).toBe(true);
    expect(() => markTourSeen(broken)).not.toThrow();
  });
});
