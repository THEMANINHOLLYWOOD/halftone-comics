import { describe, expect, it } from "vitest";
import { estimate, labTool } from "./models";
import { promptFor } from "./run";
import { SHOWCASE } from "./showcase";

describe("Glass tool", () => {
  it("is a Nano Banana 3 tool that needs no picture", () => {
    const t = labTool("glass");
    expect(t.key).toBe("glass");
    expect(t.models).toEqual(["nano"]);
    expect(t.needsImage).toBe(false);
    expect(estimate("nano", "glass")).toBeGreaterThan(estimate("nano", "create"));
  });

  it("asks for see-through glass on a transparent background", () => {
    const p = promptFor("glass", { model: "nano", tool: "glass", prompt: "a blue glass whale" });
    expect(p).toContain("a blue glass whale");
    expect(p).toMatch(/fully transparent/);
    expect(p).toMatch(/see-through/);
  });

  it("falls back to a crystal set and credits the post", () => {
    expect(promptFor("glass", { model: "nano", tool: "glass" })).toMatch(/crystal/);
    const s = SHOWCASE.find((x) => x.id === "tech-glass");
    expect(s?.tool).toBe("glass");
    expect(s?.credit?.url).toContain("cobley_ben");
  });
});
