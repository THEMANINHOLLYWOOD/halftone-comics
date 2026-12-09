// A careful look at every drawn sheet before a reader sees it. Image models
// still slip: an arm bent the wrong way at the elbow, a figure facing away
// whose hands grip as if facing us, six fingers, a face melting into a hat,
// lettering that turns into nonsense. A sheet with a slip like that is drawn
// again, told exactly what went wrong, and the cleanest take is kept.

import { lookJson, type Meter } from "./gemini";

/** What the check found on one sheet. */
export interface Inspection {
  /** Nothing a careful reader would stop at. */
  pass: boolean;
  /** Each problem in a short plain sentence, where it is and what is wrong. */
  problems: string[];
  /** 0 (clean) to 10 (unusable): used to keep the best take when none is clean. */
  severity: number;
}

export const CLEAN: Inspection = { pass: true, problems: [], severity: 0 };

/** How many times a sheet may be drawn again after failing the check. */
export const REDRAWS = 2;

const SYSTEM = [
  "You are the art director of a prestige comic book publisher. Your one job here is to stop drawings that look machine-made or physically wrong from reaching readers.",
  "Look at the sheet the way a careful reader would, panel by panel, figure by figure. Fail it only for a mistake a reader would actually notice and stop at:",
  "- Anatomy: a limb bending the wrong way or at an impossible joint; arms or legs attached wrong, missing or doubled; a body twisted so the head faces one way and the shoulders, arms or hands work as if it faced the other (a figure seen from behind whose arms reach as if seen from the front); necks that do not fit; impossible poses.",
  "- Hands and feet: extra or missing fingers or toes, fused or melted fingers, a hand on the wrong arm, a grip that cannot hold what it holds.",
  "- Faces: features melting, doubled or misplaced; eyes looking two ways; a face merging into hair, hat or background.",
  "- Objects and the place: things fused into bodies, railings or furniture passing through people, objects floating without reason, physics that is plainly broken.",
  "- Lettering: words that are misspelt, garbled, half-formed or nonsense, random letters, text that runs off or overlaps a balloon.",
  "- The machine look: smeared or waxy detail, the same face pasted on everyone, mush where detail should be.",
  "Do NOT fail a sheet for its style, colours, exaggeration that is clearly deliberate, stylised cartooning, or for things you are unsure about. When in doubt, pass it.",
  "Answer in JSON only.",
].join("\n");

const SCHEMA = {
  type: "object",
  properties: {
    pass: { type: "boolean" },
    problems: { type: "array", items: { type: "string" } },
    severity: { type: "integer" },
  },
  required: ["pass", "problems", "severity"],
};

/** Turn whatever came back into a clean answer. Anything unreadable passes: the check must never sink a page. */
export function readInspection(raw: Record<string, unknown> | null | undefined): Inspection {
  if (!raw) return CLEAN;
  const problems = Array.isArray(raw.problems)
    ? raw.problems
        .filter((p): p is string => typeof p === "string")
        .map((p) => p.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 6)
        .map((p) => (p.length > 240 ? `${p.slice(0, 237)}…` : p))
    : [];
  const severity = Math.max(0, Math.min(10, Math.round(Number(raw.severity) || 0)));
  // A failing verdict must say what is wrong, or there is nothing to fix.
  const pass = raw.pass === false && problems.length > 0 ? false : true;
  return pass ? { pass: true, problems: [], severity: 0 } : { pass, problems, severity: Math.max(severity, 1) };
}

/** Look at one drawn sheet. Never throws: no answer in time means it passes. */
export async function inspectSheet(options: {
  picture: Buffer;
  mime?: string;
  /** What the sheet is meant to show, so a deliberate choice is not taken for a slip. */
  brief: string;
  timeoutMs: number;
  meter?: Meter;
}): Promise<Inspection> {
  if (options.timeoutMs < 4000) return CLEAN;
  try {
    const raw = await lookJson({
      system: SYSTEM,
      schema: SCHEMA,
      picture: options.picture,
      mime: options.mime,
      timeoutMs: options.timeoutMs,
      meter: options.meter,
      prompt: `This comic sheet was meant to show:\n${options.brief.slice(0, 2500)}\n\nCheck it now. List each problem with where it is (which panel, which figure) and what is wrong.`,
    });
    return readInspection(raw);
  } catch (error) {
    console.warn("[inspect] no verdict, passing it:", (error as Error)?.message ?? error);
    return CLEAN;
  }
}

/** What to tell the artist when it draws a failed sheet again. */
export function fixNote(found: Inspection): string {
  return [
    "IMPORTANT, a careful art director rejected the last attempt at this sheet for these mistakes:",
    ...found.problems.map((p) => `- ${p}`),
    "Draw it again with none of them. Every body must be anatomically correct: arms bend only forward at the elbow, a figure seen from behind has its arms and hands on the side facing away from us, five fingers on every hand, faces whole and clear. Every word spelt exactly as written. Nothing that looks machine-made.",
  ].join("\n");
}

/** Of several takes, the one to keep: the first clean one, else the least bad (the earlier on a tie). */
export function bestTake<T>(takes: { take: T; found: Inspection }[]): { take: T; found: Inspection } {
  if (!takes.length) throw new Error("No takes to choose from.");
  const clean = takes.find((t) => t.found.pass);
  if (clean) return clean;
  return takes.reduce((best, t) => (t.found.severity < best.found.severity ? t : best));
}
