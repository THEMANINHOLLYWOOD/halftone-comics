import { describe, expect, it } from "vitest";
import { bestTake, CLEAN, fixNote, readInspection } from "./inspect";

describe("the art check", () => {
  it("fails a sheet only when it says what is wrong", () => {
    expect(readInspection({ pass: false, problems: ["Panel 1: the keeper faces away but his arms bend as if facing us."], severity: 7 })).toEqual({
      pass: false,
      problems: ["Panel 1: the keeper faces away but his arms bend as if facing us."],
      severity: 7,
    });
    // A fail with nothing named cannot be fixed, so it passes.
    expect(readInspection({ pass: false, problems: [], severity: 9 }).pass).toBe(true);
    expect(readInspection({ pass: false, problems: ["  "], severity: 9 }).pass).toBe(true);
  });

  it("passes anything it cannot read, so a check never sinks a page", () => {
    expect(readInspection(null)).toEqual(CLEAN);
    expect(readInspection({ verdict: "eh" })).toEqual(CLEAN);
    expect(readInspection({ pass: true, problems: ["small thing"], severity: 2 })).toEqual(CLEAN);
  });

  it("keeps severity in range and at least 1 for a fail", () => {
    expect(readInspection({ pass: false, problems: ["six fingers"], severity: 40 }).severity).toBe(10);
    expect(readInspection({ pass: false, problems: ["six fingers"], severity: -3 }).severity).toBe(1);
  });

  it("tells the artist exactly what to fix", () => {
    const note = fixNote({ pass: false, problems: ["Cover: arms bent backwards at the elbow", "Balloon 2 reads 'DONT DOO THTTTT'"], severity: 8 });
    expect(note).toContain("- Cover: arms bent backwards at the elbow");
    expect(note).toContain("DONT DOO THTTTT");
    expect(note).toMatch(/arms bend only forward at the elbow/);
  });

  it("keeps the first clean take, else the least bad", () => {
    const bad = (severity: number) => ({ pass: false, problems: ["x"], severity });
    expect(bestTake([{ take: "a", found: bad(6) }, { take: "b", found: CLEAN }, { take: "c", found: CLEAN }]).take).toBe("b");
    expect(bestTake([{ take: "a", found: bad(6) }, { take: "b", found: bad(3) }, { take: "c", found: bad(3) }]).take).toBe("b");
    expect(() => bestTake([])).toThrow();
  });
});
