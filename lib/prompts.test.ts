import { expect, test } from "vitest";
import { ERAS, getEra } from "./eras";
import {
  backPrompt,
  cleanTitle,
  continuationRequest,
  coverPrompt,
  NO_PUBLISHER,
  pagePrompt,
  referenceNote,
  scriptRequest,
  scriptSchema,
  scriptSystem,
  dynamic,
  promptStyle,
  sharePrompt,
} from "./prompts";
import { SHOT_ANGLES, SHOT_SIZES } from "./shots";
import type { ComicScript, ScriptPage } from "./types";

test("cleanTitle trims, collapses spaces, drops control chars and caps at 60", () => {
  expect(cleanTitle("  The   Night\u0007 Shift ")).toBe("The Night Shift");
  expect(cleanTitle("x".repeat(80))).toHaveLength(60);
  expect(cleanTitle("   ")).toBeUndefined();
  expect(cleanTitle(42)).toBeUndefined();
});

test("scriptRequest pins a given title", () => {
  expect(scriptRequest("", [], "Cat Patrol")).toContain('The title is fixed: "Cat Patrol"');
  expect(scriptRequest("", [])).not.toContain("The title is fixed");
});

// ---- no publisher mark ----------------------------------------------------

function book(over: Partial<ComicScript> = {}): ComicScript {
  return {
    title: "CAT PATROL",
    tagline: "Nine lives, one beat",
    logline: "A lighthouse cat keeps the harbour safe.",
    setting: "A windy harbour town",
    characters: [{ name: "Mitts", look: "a grey tabby in a yellow raincoat" }],
    cover: { concept: "Mitts on the lighthouse rail, lamp blazing behind her", blurb: "She never sleeps!" },
    pages: [],
    back: { concept: "The harbour at dawn" },
    ...over,
  };
}

test("covers, back covers and posters carry no publisher name or slogan, in any era", () => {
  for (const era of ERAS) {
    const sheets = [coverPrompt(book(), era, 3, ""), backPrompt(book(), era, ""), sharePrompt(book(), era, 3)];
    for (const prompt of sheets) {
      expect(prompt).not.toMatch(/\bBRN\b|HOT COMIC/i);
      // The image model is told so in plain words: no company name, real or invented.
      expect(prompt).toContain(NO_PUBLISHER);
      expect(NO_PUBLISHER).toMatch(/do not letter any publisher.*real or invented/i);
      // And nothing else in the brief asks for one.
      expect(prompt.replace(NO_PUBLISHER, "")).not.toMatch(/imprint|publisher/i);
    }
  }
});

test("the cover still letters what a cover needs: title, issue number and blurb", () => {
  const prompt = coverPrompt(book(), getEra("newsstand"), 7, "");
  expect(prompt).toContain('"CAT PATROL"');
  expect(prompt).toContain('"#7"');
  expect(prompt).toContain('"She never sleeps!"');
  expect(prompt).toContain("75¢");
});

test("the script writer is not told it works for a publisher", () => {
  expect(scriptSystem(getEra("newsstand"), { min: 4, max: 4 }, false)).not.toMatch(/\bBRN\b|editor at/i);
});

// ---- film grammar ------------------------------------------------------------

const system = () => scriptSystem(getEra("newsstand"), { min: 4, max: 4 }, false);

test("the writer is told to direct every panel as a deliberate shot", () => {
  const rules = system();
  // The three fields each panel carries, with every size and angle spelled out.
  expect(rules).toMatch(/`size`/);
  expect(rules).toMatch(/`angle`/);
  expect(rules).toMatch(/`purpose`/);
  for (const size of SHOT_SIZES) expect(rules).toContain(size);
  for (const angle of SHOT_ANGLES) expect(rules).toContain(angle);
});

test("the writer is given the film grammar in plain words", () => {
  const rules = system();
  expect(rules).toMatch(/open the book, and every new scene or place, on an establishing shot/i);
  expect(rules).toMatch(/makes the place feel big and real/i);
  expect(rules).toMatch(/never give two neighbouring panels the same `size`/i);
  expect(rules).toMatch(/small figure against a huge place/i);
  expect(rules).toMatch(/silhouettes/i);
  expect(rules).toMatch(/light that comes from something in the scene/i);
  expect(rules).toMatch(/low angles when someone has the power/i);
  expect(rules).toMatch(/high angles when someone is small, lost or in danger/i);
  expect(rules).toMatch(/cut-aways and inserts/i);
  expect(rules).toMatch(/hands, objects, signs, clocks/i);
  expect(rules).toMatch(/splash/i);
  expect(rules).toMatch(/quiet panel or two breathe/i);
  expect(rules).toMatch(/end every page on a beat that makes the reader turn it/i);
  expect(rules).toMatch(/run the full width of the page/i);
  // The grammar serves the story the person asked for, not the other way round.
  expect(rules).toMatch(/what the person asked for comes first/i);
  // And the rules that were already there still stand.
  expect(rules).toMatch(/stay faithful to the source material/i);
  expect(rules).toMatch(/never more than two/i);
  expect(rules).toMatch(/no existing comic characters/i);
});

test("no prompt names a film-maker, a franchise or anyone else's character", () => {
  const borrowed = /nolan|batman|iron\s*man|dark knight|gotham|marvel|\bdc\b|avengers|superman|spider|stark|imax|inception|interstellar/i;
  const era = getEra("modern");
  const page = { summary: "", panels: [{ shot: "", size: "wide" as const, angle: "low" as const, purpose: "establish", action: "The plaza.", dialogue: [] }] };
  const all = [
    system(),
    scriptSystem(era, { min: 0, max: 0 }, true),
    scriptRequest("an idea", ["a note"], "A Title", "", "background"),
    coverPrompt(book(), era, 1, ""),
    pagePrompt(book(), page, 1, era, ""),
    backPrompt(book(), era, ""),
    sharePrompt(book(), era, 1),
  ];
  for (const text of all) expect(text).not.toMatch(borrowed);
});

test("the script schema asks for each panel's size, angle and purpose, from the fixed vocabulary", () => {
  const schema = scriptSchema({ min: 4, max: 4 }, false) as never as {
    properties: { pages: { items: { properties: { panels: { items: { properties: Record<string, { enum?: string[] }>; required: string[] } } } } } };
  };
  const panel = schema.properties.pages.items.properties.panels.items;
  expect(panel.properties.size.enum).toEqual([...SHOT_SIZES]);
  expect(panel.properties.angle.enum).toEqual([...SHOT_ANGLES]);
  expect(panel.required).toEqual(["size", "angle", "purpose", "action", "dialogue"]);
  // The free-worded `shot` is made from them afterwards, not asked for.
  expect(panel.properties.shot).toBeUndefined();
  expect(panel.properties.timestamp).toBeUndefined();
  const video = scriptSchema({ min: 4, max: 4 }, true) as typeof schema;
  expect(video.properties.pages.items.properties.panels.items.required).toContain("timestamp");
});

const directedPage: ScriptPage = {
  summary: "Arrival",
  panels: [
    { shot: "Extreme wide shot, high angle", size: "extreme wide", angle: "high", purpose: "establish the plaza at night", action: "The plaza glows under string lights; Mitts is a dot by the fountain.", dialogue: [] },
    { shot: "Medium shot, eye level", size: "medium", angle: "eye level", purpose: "meet the hero", action: "Mitts shakes rain off her coat.", dialogue: [{ speaker: "MITTS", text: "Late again." }] },
    { shot: "Extreme close shot, low angle", size: "extreme close", angle: "low", purpose: "insert: the clock", action: "A clock face reading 11:58.", dialogue: [], sfx: "TICK" },
  ],
};

test("each panel's shot reaches the drawing prompt, ahead of what is drawn in it", () => {
  const prompt = pagePrompt(book(), directedPage, 1, getEra("modern"), "");
  expect(prompt).toMatch(/PANEL 1 — EXTREME WIDE SHOT: [^\n]*tiny[^\n]*looking down\. Purpose: establish the plaza at night\. The plaza glows under string lights/);
  expect(prompt).toMatch(/PANEL 2 — MEDIUM SHOT: [^\n]*waist up[^\n]*eye level\. Purpose: meet the hero\. Mitts shakes rain/);
  expect(prompt).toMatch(/PANEL 3 — EXTREME CLOSE SHOT: [^\n]*one detail fills the whole panel[^\n]*looking up\. Purpose: insert: the clock\. A clock face/);
  expect(prompt).toContain('  Balloon, MITTS: "Late again."');
  expect(prompt).toContain('  Sound effect: "TICK"');
  // The artist is told the shots are instructions, and the panels are sized by them.
  expect(prompt).toMatch(/CAMERA: [^\n]*instructions, not suggestions/);
  expect(prompt).toContain("LAYOUT: 3 panels in 2 tiers");
  expect(prompt).toContain("Tier 1: panel 1 alone, running the full width of the page, the tallest tier on the page.");
  expect(prompt).toContain("Tier 2: panels 2 and 3 side by side.");
});

test("a page from an older script is briefed exactly as before", () => {
  const old: ScriptPage = { summary: "", panels: [{ shot: "wide establishing shot", action: "The harbour.", dialogue: [] }, { shot: "low-angle close-up", action: "Mitts glares.", dialogue: [] }] };
  const prompt = pagePrompt(book(), old, 2, getEra("newsstand"), "");
  expect(prompt).toContain("PANEL 1 — wide establishing shot. The harbour.");
  expect(prompt).toContain("PANEL 2 — low-angle close-up. Mitts glares.");
  expect(prompt).toContain("LAYOUT: 2 panels, read left to right and top to bottom: two stacked wide panels. Clean even gutters");
  expect(prompt).not.toContain("CAMERA:");
});

test("researched background reaches the writer, and the look of a real place reaches every drawing", () => {
  const brief = "BACKGROUND: One Loudoun is a brick-paved district.";
  expect(scriptRequest("a night out", [], undefined, "", brief)).toContain(brief);
  expect(scriptRequest("a night out", [])).not.toMatch(/background/i);
  expect(continuationRequest(book(), "more", [], brief)).toContain(brief);

  const place = "THE REAL PLACE: brick pavements, string lights.";
  const era = getEra("modern");
  expect(pagePrompt(book(), directedPage, 1, era, "", place)).toContain(place);
  expect(coverPrompt(book(), era, 1, "", place)).toContain(place);
  expect(backPrompt(book(), era, "", place)).toContain(place);
  expect(sharePrompt(book(), era, 1, place)).toContain(place);
  expect(pagePrompt(book(), directedPage, 1, era, "")).not.toMatch(/REAL PLACE/);
});

test("the artist is told how to use a real photograph of the place", () => {
  const note = referenceNote(false, false, true, false, true);
  expect(note).toMatch(/References labelled PLACE are real photographs/);
  expect(note).toMatch(/do not copy any people/i);
  expect(note).toMatch(/time of day, weather and season come from the script/i);
  expect(note).toMatch(/Never paste, trace or collage a photograph/);
  expect(referenceNote(false, false, true)).not.toMatch(/PLACE/);
});

test("v2 tells the story in pictures; v1 is kept whole for rollback", () => {
  const range = { min: 4, max: 4 };
  const v2 = scriptSystem(getEra("prestige"), range, false, "v2");
  expect(v2).toMatch(/at least half of all panels carry no words/i);
  expect(v2).toMatch(/dialogue only when it moves the story/i);
  expect(v2).toMatch(/visual motif/i);
  expect(v2).not.toMatch(/at most 14 words per balloon/);
  const v1 = scriptSystem(getEra("prestige"), range, false, "v1");
  expect(v1).toMatch(/at most two balloons per panel, at most 14 words per balloon/);
  expect(v1).not.toMatch(/HOW THIS BOOK TELLS ITS STORY/);
  expect(dynamic("v1")).toMatch(/greatest comic book art of all time/);
  expect(dynamic("v2")).toMatch(/negative space/);
});

test("the switch reads COMIC_PROMPT_STYLE, and defaults to v2", () => {
  const was = process.env.COMIC_PROMPT_STYLE;
  delete process.env.COMIC_PROMPT_STYLE;
  expect(promptStyle()).toBe("v2");
  process.env.COMIC_PROMPT_STYLE = "v1";
  expect(promptStyle()).toBe("v1");
  if (was === undefined) delete process.env.COMIC_PROMPT_STYLE;
  else process.env.COMIC_PROMPT_STYLE = was;
});
