// Changing a finished page's words. What someone typed is tidied here, and
// the difference from the page as written is put into words an artist can
// follow, so only the lettering (or the one panel) that changed is redrawn.

import { SHOT_ANGLES, SHOT_SIZES } from "./shots";
import type { ScriptLine, ScriptPage, ScriptPanel } from "./types";

export const MAX_PANELS = 7;
export const MAX_BALLOONS = 3;
const LIMITS = { shot: 120, purpose: 120, action: 400, speaker: 40, balloon: 160, caption: 200, sfx: 30, summary: 300 };

/** One line of typed text: a string, single spaces, clipped. Anything else is empty. */
export function cleanLine(raw: unknown, limit: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit).trim();
}

/** A page's panels from a request body, or null when there is nothing usable in it. */
export function cleanPanels(raw: unknown): ScriptPanel[] | null {
  if (!Array.isArray(raw)) return null;
  const panels: ScriptPanel[] = [];
  for (const entry of raw as Partial<ScriptPanel>[]) {
    if (!entry || typeof entry !== "object") continue;
    const action = cleanLine(entry.action, LIMITS.action);
    if (!action) continue;
    const dialogue: ScriptLine[] = [];
    for (const line of Array.isArray(entry.dialogue) ? (entry.dialogue as Partial<ScriptLine>[]) : []) {
      const text = cleanLine(line?.text, LIMITS.balloon);
      if (text && dialogue.length < MAX_BALLOONS) dialogue.push({ speaker: cleanLine(line?.speaker, LIMITS.speaker), text });
    }
    const panel: ScriptPanel = { shot: cleanLine(entry.shot, LIMITS.shot), action, dialogue };
    // The camera the writer chose stays with the panel while its words are edited.
    const size = SHOT_SIZES.find((s) => s === entry.size);
    const angle = SHOT_ANGLES.find((a) => a === entry.angle);
    const purpose = cleanLine(entry.purpose, LIMITS.purpose);
    if (size) panel.size = size;
    if (angle) panel.angle = angle;
    if (purpose) panel.purpose = purpose;
    const caption = cleanLine(entry.caption, LIMITS.caption);
    const sfx = cleanLine(entry.sfx, LIMITS.sfx);
    if (caption) panel.caption = caption;
    if (sfx) panel.sfx = sfx;
    if (typeof entry.timestamp === "number" && Number.isFinite(entry.timestamp)) panel.timestamp = entry.timestamp;
    panels.push(panel);
    if (panels.length >= MAX_PANELS) break;
  }
  return panels.length ? panels : null;
}

export const cleanSummary = (raw: unknown) => cleanLine(raw, LIMITS.summary);

const same = (a?: string, b?: string) => (a ?? "").trim() === (b ?? "").trim();
const balloons = (panel: ScriptPanel) => (panel.dialogue ?? []).filter((line) => line.text?.trim());

/**
 * What changed on a page, for the artist. `fresh` means the panels themselves
 * were added or removed, so the page is laid out and drawn again; otherwise
 * `text` lists the changes to make to the page as drawn ("" when there are none).
 */
export function pageChange(before: ScriptPage, after: ScriptPage): { fresh: boolean; text: string } {
  if (before.panels.length !== after.panels.length) return { fresh: true, text: "" };
  const said: string[] = [];
  after.panels.forEach((now, i) => {
    const was = before.panels[i];
    const n = i + 1;
    if (!same(was.action, now.action) || !same(was.shot, now.shot)) {
      said.push(`Panel ${n} now shows: ${[now.shot.trim(), now.action.trim()].filter(Boolean).join(". ")}`);
    }
    const lines = balloons(now);
    const old = balloons(was);
    if (lines.length !== old.length || lines.some((line, k) => !same(line.text, old[k].text) || !same(line.speaker, old[k].speaker))) {
      said.push(
        lines.length
          ? `In panel ${n}, the balloons now read, in order: ${lines.map((line) => `${line.speaker.trim() || "Someone"}: "${line.text.trim()}"`).join("; ")}.`
          : `In panel ${n}, take out every speech balloon.`,
      );
    }
    if (!same(was.caption, now.caption)) {
      said.push(now.caption?.trim() ? `In panel ${n}, the caption box now reads: "${now.caption.trim()}".` : `In panel ${n}, take out the caption box.`);
    }
    if (!same(was.sfx, now.sfx)) {
      said.push(now.sfx?.trim() ? `In panel ${n}, the sound effect now reads: "${now.sfx.trim()}".` : `In panel ${n}, take out the sound effect.`);
    }
  });
  return { fresh: false, text: said.join(" ") };
}

export interface CoverWords {
  title: string;
  blurb: string;
  concept: string;
}

/** What changed on the front cover, for the artist ("" when nothing did). */
export function coverChange(before: CoverWords, after: CoverWords): string {
  const said: string[] = [];
  if (!same(before.title, after.title)) said.push(`The masthead title now reads exactly: "${after.title.trim()}".`);
  if (!same(before.blurb, after.blurb)) {
    said.push(after.blurb.trim() ? `The cover blurb now reads exactly: "${after.blurb.trim()}".` : "Take the cover blurb off.");
  }
  if (!same(before.concept, after.concept)) said.push(`The cover image now shows: ${after.concept.trim()}`);
  return said.join(" ");
}

/** What changed on the back cover, for the artist ("" when nothing did). */
export function backChange(before: string, after: string): string {
  return same(before, after) ? "" : `The back cover now shows: ${after.trim()}`;
}
