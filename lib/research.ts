// Research, before the script is written: the real places, venues, public
// events, teams, schools and landmarks an idea names are looked up, and the
// writer is handed a short factual brief (what the place really looks like,
// what the event is, small true details worth drawing).
//
//   1. Ask which real, public things the idea calls by name. Never people,
//      and never a plain noun ("the lighthouse" is no lighthouse in
//      particular): what the model offers is checked against the idea's own
//      words, so nothing is looked up that the person did not name.
//   2. Look those up with Gemini's Google Search grounding.
//   3. For whatever search did not cover (it is refused on the free tier, and
//      may be slow, empty, or leave a subject out): read the subject's
//      encyclopedia entry instead and have the model set out what is firmly
//      established.
//
// It never holds a comic up or fails one: every step has a share of one time
// budget, and any failure means the comic is written without research. Only
// the subjects' names leave step 1, so a person named in the idea is never
// searched for. The brief is private (kept with the job, not the comic): it
// feeds the script, and the look of a place reaches the artist as plain words.

import { askJson } from "./gemini";

export type SubjectKind = "place" | "event" | "thing";

export interface Subject {
  name: string;
  kind: SubjectKind;
  /** City, region or country, when known. */
  where: string;
}

export interface Finding extends Subject {
  /** What it is, in a sentence or two. */
  about: string;
  /** What it really looks like, for someone who has to draw it. */
  look: string;
  /** Small true details worth drawing. */
  details: string[];
}

export interface Research {
  findings: Finding[];
  /** "search": Google Search grounding. "notes": encyclopedia entries and what is firmly established. */
  via: "search" | "notes";
}

export interface ResearchDeps {
  ask: typeof askJson;
  /** A subject's encyclopedia entry, or "" when there is none. */
  notes: (subject: Subject, timeoutMs: number) => Promise<string>;
  now: () => number;
  log: (line: string) => void;
}

const MAX_SUBJECTS = 4;
const MAX_FINDINGS = 6;
/** Below this, a question is not worth starting. */
const MIN_STEP_MS = 3000;
const KINDS: SubjectKind[] = ["place", "event", "thing"];

const line = (raw: unknown, limit: number): string =>
  typeof raw === "string"
    ? raw
        // Citation marks and emphasis a model may leave in.
        .replace(/\[\d+(,\s*\d+)*\]|\*\*|__/g, "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([.,;:])/g, "$1")
        .trim()
        .slice(0, limit)
        .trim()
    : "";

/** A home address or somebody's own home: never looked up. */
const PRIVATE_PLACE =
  /^\d+[a-z]?\s+.*\b(street|st|road|rd|avenue|ave|lane|ln|drive|dr|court|ct|way|place|pl|boulevard|blvd|terrace|circle|cir)\.?$|^(my|our|his|her|their)\b|\b\w+['’]s\s+(house|home|apartment|flat|place|room|bedroom|backyard|garden|garage|basement|office|desk)\b/i;

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const wordsOf = (text: string) => plain(text).split(" ").filter(Boolean);

/** Words that say what kind of place or occasion something is, not which one. */
const PLAIN_WORDS = new Set(
  [
    "a an the my our his her their this that some",
    "local town city village downtown state public high middle elementary primary junior senior",
    "lighthouse park school college university campus mall plaza square market shop store bar pub club restaurant cafe diner bakery",
    "cinema theater theatre museum library church temple mosque hospital airport station harbor harbour port pier dock beach lake river",
    "mountain forest woods desert island farm barn house home street road avenue bridge tower castle stadium arena gym pool playground zoo",
    "garden office factory hotel motel neighborhood neighbourhood suburb countryside courthouse hall center centre",
    "party birthday wedding funeral graduation prom festival fair parade carnival concert game match holiday vacation trip reunion",
    "night day morning evening weekend summer winter spring autumn fall team class",
  ]
    .join(" ")
    .split(" "),
);

/** Words too common to show, on their own, that an idea names something. */
const WEAK_WORDS = new Set(
  "one two three new old big little great grand royal saint st mount mt fort north south east west upper lower central main first national international and of in at for on".split(" "),
);

/** A kind of thing rather than one in particular: "the lighthouse", "high school", "a birthday party". */
export function isPlainNoun(name: string): boolean {
  return wordsOf(name).every((word) => PLAIN_WORDS.has(word));
}

/** Does the idea itself name this: the whole name as typed, or a word of it that is its own. */
function isNamedIn(name: string, idea: string): boolean {
  const text = ` ${plain(idea)} `;
  if (text.includes(` ${plain(name)} `)) return true;
  const said = new Set(text.split(" "));
  return wordsOf(name).some((word) => word.length >= 3 && !PLAIN_WORDS.has(word) && !WEAK_WORDS.has(word) && said.has(word));
}

/**
 * What the first step may hand on: a few public places, events and things,
 * each once, each a particular one, and (given the idea) each named in it.
 */
export function cleanSubjects(raw: unknown, idea?: string): Subject[] {
  if (!Array.isArray(raw)) return [];
  const subjects: Subject[] = [];
  for (const entry of raw as Partial<Subject>[]) {
    if (!entry || typeof entry !== "object") continue;
    const name = line(entry.name, 80);
    const kind = KINDS.find((k) => k === entry.kind);
    if (name.length < 2 || !kind || PRIVATE_PLACE.test(name)) continue;
    if (isPlainNoun(name) || (idea !== undefined && !isNamedIn(name, idea))) continue;
    if (subjects.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue;
    subjects.push({ name, kind, where: line(entry.where, 80) });
    if (subjects.length >= MAX_SUBJECTS) break;
  }
  return subjects;
}

/** What was found, kept only for the subjects asked about. */
export function cleanFindings(raw: unknown, subjects: Subject[]): Finding[] {
  if (!Array.isArray(raw)) return [];
  const findings: Finding[] = [];
  for (const entry of raw as Partial<Finding>[]) {
    if (!entry || typeof entry !== "object") continue;
    // The name as given, or given back with its number or its details ("1. One Loudoun (place, …)").
    const name = ` ${plain(line(entry.name, 120))} `;
    const subject = subjects.find((s) => name.trim() === plain(s.name)) ?? subjects.find((s) => name.includes(` ${plain(s.name)} `));
    if (!subject || findings.some((f) => f.name === subject.name)) continue;
    const about = line(entry.about, 320);
    const look = line(entry.look, 600);
    if (!about && !look) continue;
    const details = (Array.isArray(entry.details) ? entry.details : []).map((d) => line(d, 140)).filter(Boolean).slice(0, 5);
    findings.push({ ...subject, where: line(entry.where, 80) || subject.where, about, look, details });
  }
  return findings;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** The brief as the script writer is handed it. "" when there is nothing to say. */
export function researchBrief(research: Research | null | undefined): string {
  if (!research?.findings.length) return "";
  const lines = research.findings.map((f) => {
    const parts = [
      f.about ? sentence(f.about) : "",
      f.look ? `What it looks like: ${sentence(f.look)}` : "",
      f.details.length ? `Worth drawing: ${sentence(f.details.join("; "))}` : "",
    ].filter(Boolean);
    return `- ${f.name} (${[f.kind, f.where].filter(Boolean).join(", ")}): ${parts.join(" ")}`;
  });
  return [
    "Researched background on the real places and events this idea names. It is true to life: use it to set the story where it really happens. It is background only, so do not quote it.",
    ...lines,
  ].join("\n");
}

/** What the real places look like, for the drawing prompts (the image model cannot look anything up). */
export function placeNote(research: Research | null | undefined): string {
  const places = (research?.findings ?? []).filter((f) => f.kind === "place" && f.look).slice(0, 2);
  if (!places.length) return "";
  return [
    "REAL PLACES IN THIS STORY. Wherever a panel is set in one of them, draw it true to this, so someone who knows it would recognise it, with no shop names, brand names or logos:",
    ...places.map((f) => `- ${[f.name, f.where].filter(Boolean).join(", ")}: ${[sentence(f.look), ...f.details.map(sentence)].join(" ").slice(0, 700)}`),
  ].join("\n");
}

/** What a comic knows after more of it was researched: new findings replace old ones of the same name. */
export function mergeResearch(old: Research | undefined, fresh: Research | null): Research | undefined {
  if (!fresh?.findings.length) return old;
  if (!old?.findings.length) return fresh;
  const names = new Set(fresh.findings.map((f) => f.name.toLowerCase()));
  return {
    via: fresh.via,
    findings: [...old.findings.filter((f) => !names.has(f.name.toLowerCase())), ...fresh.findings].slice(-MAX_FINDINGS),
  };
}

// ---- the questions ----------------------------------------------------------

const str = { type: "string" };

const SUBJECTS_SYSTEM = [
  "You read someone's idea for a comic and list the real-world things in it that could be looked up, so the comic can show them truthfully.",
  "List only things that really exist and that the text calls by their own name: places (districts, venues, parks, schools, stadiums, landmarks, towns), public events and traditions, and public things (teams, institutions, famous objects).",
  "A plain noun names nothing in particular: 'a lighthouse', 'the mall', 'school', 'the beach', 'a birthday party'. Leave those out. Never guess which one was meant, and never pick a real one to stand for it.",
  "Never list people: no private individuals, no public figures, no fictional characters. Never list anyone's home, a home address, or a private workplace.",
  "`name` is the thing's usual name. `kind` is place, event or thing. `where` is its city and region or country if you are sure of it, else empty.",
  `At most ${MAX_SUBJECTS}, the ones that matter most to the story first. If the idea names nothing real, answer with an empty list.`,
  "`when` is the time of day and season the story happens in, if the idea says or plainly implies it, else empty.",
].join("\n");

const SUBJECTS_SCHEMA = {
  type: "object",
  properties: {
    subjects: {
      type: "array",
      maxItems: MAX_SUBJECTS,
      items: {
        type: "object",
        properties: { name: str, kind: { type: "string", enum: KINDS }, where: str },
        required: ["name", "kind", "where"],
      },
    },
    when: str,
  },
  required: ["subjects", "when"],
};

const FINDINGS_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: { name: str, where: str, about: str, look: str, details: { type: "array", items: str } },
        required: ["name", "where", "about", "look", "details"],
      },
    },
  },
  required: ["findings"],
};

const lookupSystem = (source: string) =>
  [
    "You are the researcher for a comic artist who has never been to these places. For each subject you are given, report what is true about it, briefly.",
    source,
    "For each subject:",
    "- `name`: exactly as given to you. `where`: its city and region or country.",
    "- `about`: what it is, in one or two sentences. For an event: what happens, when in the year, and the mood.",
    "- `look`: for a place or a thing that can be seen, what it really looks like to someone standing there: the architecture and materials, the layout (streets, plaza, levels), the signature sights a local would recognise, and how it is lit at the time of day and season the story happens in. At most 80 words. Empty for an event.",
    "- `details`: up to 5 small true details worth drawing, at most 15 words each.",
    "Describe shops and businesses by what they are (a dine-in cinema, a barn-style hall), never by brand name.",
    "Leave out anything you are not sure is true. If you can report nothing reliable about a subject, leave that subject out altogether. Never report on private individuals.",
    'Answer with one JSON object and nothing else, in this shape: {"findings":[{"name":"","where":"","about":"","look":"","details":[""]}]}',
  ].join("\n");

const SEARCH_SOURCE = "Look each subject up with Google Search and report only what the results support.";
const NOTES_SOURCE =
  "Work from the reference notes given with each subject, and add only what is widely known about it and you are certain of. Notes that are about something else of a similar name are to be ignored.";

function lookupPrompt(subjects: Subject[], when: string, notes?: string[]): string {
  const lines = subjects.map((s, i) => {
    const head = `${i + 1}. ${s.name} (${[s.kind, s.where].filter(Boolean).join(", ")})`;
    if (!notes) return head;
    return `${head}\n   Reference notes: ${notes[i] || "none found."}`;
  });
  return [`Subjects:`, ...lines, when ? `\nThe story happens: ${when}.` : ""].filter(Boolean).join("\n");
}

/** A short, safe description of why a step failed, for the server log: never the question itself. */
function reason(error: unknown): string {
  const e = error as { status?: number; statusCode?: number; name?: string; message?: string };
  const status = Number(e?.status ?? e?.statusCode ?? 0);
  return [status ? `HTTP ${status}` : "", e?.name && e.name !== "Error" ? e.name : "", String(e?.message ?? error).slice(0, 120)].filter(Boolean).join(" ");
}

// ---- the encyclopedia ---------------------------------------------------------

/** Sent to public reference services: names the kind of client, nothing about the site's owner or visitor. */
export const LOOKUP_AGENT = "comics-site/1.0 (reference lookup)";

/** The opening of a subject's Wikipedia entry, or "" when there is none that is plainly about it. */
async function encyclopedia(subject: Subject, timeoutMs: number): Promise<string> {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  const query = { action: "query", format: "json", generator: "search", gsrsearch: subject.name, gsrlimit: "1", prop: "extracts", exintro: "1", explaintext: "1", redirects: "1" };
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const res = await fetch(url, { headers: { "user-agent": LOOKUP_AGENT }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) return "";
  const data = (await res.json()) as { query?: { pages?: Record<string, { title?: string; extract?: string }> } };
  const page = Object.values(data.query?.pages ?? {})[0];
  const extract = line(page?.extract, 1200);
  // The top hit for a name nobody wrote about is some other article: keep it only if it mentions the subject.
  return extract && plain(`${page?.title} ${extract}`).includes(plain(subject.name)) ? extract : "";
}

// ---- the step -------------------------------------------------------------------

const DEFAULTS: ResearchDeps = {
  ask: askJson,
  notes: encyclopedia,
  now: Date.now,
  log: (text) => console.warn(text),
};

/**
 * Look up what `idea` (the person's own words: prompt, title, layout notes)
 * names. Returns within `budgetMs`, and returns null rather than throwing:
 * a comic is never held up or failed by its research.
 */
export async function researchIdea(idea: string, budgetMs: number, deps: Partial<ResearchDeps> = {}): Promise<Research | null> {
  const { ask, notes, now, log } = { ...DEFAULTS, ...deps };
  const started = now();
  const left = () => budgetMs - (now() - started);
  const words = idea.trim().slice(0, 4000);
  if (!words || left() < MIN_STEP_MS) return null;

  try {
    const named = await ask({ prompt: words, system: SUBJECTS_SYSTEM, schema: SUBJECTS_SCHEMA, timeoutMs: Math.min(left(), 10_000) });
    const subjects = cleanSubjects(named?.subjects, words);
    if (!subjects.length) return null;
    const when = line(named.when, 120);

    let searched: Finding[] = [];
    if (left() >= MIN_STEP_MS) {
      try {
        const found = await ask({
          prompt: lookupPrompt(subjects, when),
          system: lookupSystem(SEARCH_SOURCE),
          schema: FINDINGS_SCHEMA,
          timeoutMs: Math.min(left(), 20_000),
          search: true,
        });
        searched = cleanFindings(found?.findings, subjects);
        if (!searched.length) log("[research] search found nothing usable; trying reference notes");
      } catch (error) {
        log(`[research] search grounding unavailable (${reason(error)}); trying reference notes`);
      }
    }

    // Whatever the search did not cover (it may be refused, empty, or leave a subject out) is read up instead.
    const missing = subjects.filter((subject) => !searched.some((f) => f.name === subject.name));
    const read = missing.length ? await fromNotes(missing, when, left, { ask, notes, log }) : [];
    const known = [...searched, ...read];
    const findings = subjects.flatMap((subject) => known.filter((f) => f.name === subject.name));
    return findings.length ? { findings, via: searched.length ? "search" : "notes" } : null;
  } catch (error) {
    log(`[research] skipped (${reason(error)})`);
    return null;
  }
}

/** The stand-in for search: each subject's encyclopedia entry, and what the model is certain of. Never throws. */
async function fromNotes(
  subjects: Subject[],
  when: string,
  left: () => number,
  { ask, notes, log }: Pick<ResearchDeps, "ask" | "notes" | "log">,
): Promise<Finding[]> {
  try {
    if (left() < MIN_STEP_MS * 2) return [];
    const noteTime = Math.min(5000, left() / 3);
    const read = await Promise.all(subjects.map((subject) => notes(subject, noteTime).catch(() => "")));
    if (left() < MIN_STEP_MS) return [];
    const found = await ask({ prompt: lookupPrompt(subjects, when, read), system: lookupSystem(NOTES_SOURCE), schema: FINDINGS_SCHEMA, timeoutMs: left() });
    return cleanFindings(found?.findings, subjects);
  } catch (error) {
    log(`[research] reference notes unavailable (${reason(error)})`);
    return [];
  }
}
