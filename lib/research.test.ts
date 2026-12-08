import { expect, test } from "vitest";
import { cleanFindings, cleanSubjects, isPlainNoun, mergeResearch, placeNote, researchBrief, researchIdea, type Research, type ResearchDeps, type Subject } from "./research";

const ONE_LOUDOUN: Subject = { name: "One Loudoun", kind: "place", where: "Ashburn, Virginia" };
const BLACKOUT: Subject = { name: "Blackout Wednesday", kind: "event", where: "" };

const FOUND = {
  findings: [
    {
      name: "One Loudoun",
      where: "Ashburn, Virginia",
      about: "An outdoor shopping, dining and entertainment district built around a central plaza.",
      look: "Low brick and stone shopfronts on brick-paved streets around a plaza with tall white light pylons.",
      details: ["String lights over the plaza", "A barn-style events hall", "Outdoor fire pits"],
    },
    { name: "Blackout Wednesday", about: "The night before Thanksgiving, when home-town bars are packed with old friends.", look: "", details: ["Queues outside every bar"] },
  ],
};

type Ask = Parameters<ResearchDeps["ask"]>[0];

/** A stand-in for Gemini: answers the three kinds of question in order, or throws. */
function fakes(answers: { subjects?: unknown; search?: unknown; plain?: unknown }) {
  const asked: Ask[] = [];
  const looked: string[] = [];
  const logged: string[] = [];
  let clock = 0;
  const give = (value: unknown) => {
    if (value instanceof Error) throw value;
    return value as Record<string, unknown>;
  };
  return {
    asked,
    looked,
    logged,
    tick: (ms: number) => void (clock += ms),
    deps: {
      ask: async (options: Ask) => {
        asked.push(options);
        if (asked.length === 1) return give(answers.subjects);
        return give(options.search ? answers.search : answers.plain);
      },
      notes: async (subject: Subject) => {
        looked.push(subject.name);
        return `Notes on ${subject.name}.`;
      },
      now: () => clock,
      log: (line: string) => void logged.push(line),
    },
  };
}

const SUBJECTS = { subjects: [ONE_LOUDOUN, BLACKOUT], when: "the night before Thanksgiving, late November" };

test("the real places and events an idea names are looked up with search", async () => {
  const f = fakes({ subjects: SUBJECTS, search: FOUND });
  const research = await researchIdea("Crazy blackout Wednesday in One Loudoun", 40_000, f.deps);
  expect(research?.via).toBe("search");
  expect(research?.findings.map((x) => `${x.name}/${x.kind}`)).toEqual(["One Loudoun/place", "Blackout Wednesday/event"]);
  expect(research?.findings[0].look).toMatch(/brick-paved/);
  // Two questions: what does it name, then the search. No fallback was needed.
  expect(f.asked.map((a) => !!a.search)).toEqual([false, true]);
  expect(f.looked).toEqual([]);
});

test("only the subjects go to the search, never the person's own words", async () => {
  const f = fakes({ subjects: { subjects: [ONE_LOUDOUN] }, search: FOUND });
  await researchIdea("My cousin Priya Raman gets lost at One Loudoun on her birthday", 40_000, f.deps);
  expect(f.asked[0].prompt).toContain("Priya Raman");
  expect(f.asked[1].prompt).toContain("One Loudoun");
  expect(f.asked[1].prompt).not.toMatch(/Priya|Raman|cousin|birthday/);
  // And both steps are told to leave private people alone.
  expect(f.asked[0].system).toMatch(/never (list )?people/i);
  expect(f.asked[1].system).toMatch(/never report on private individuals/i);
});

test("when search is refused, an encyclopedia lookup stands in, and the comic is not held up", async () => {
  const refused = Object.assign(new Error("429 You exceeded your current quota"), { status: 429 });
  const f = fakes({ subjects: SUBJECTS, search: refused, plain: FOUND });
  const research = await researchIdea("Crazy blackout Wednesday in One Loudoun", 40_000, f.deps);
  expect(research?.via).toBe("notes");
  expect(research?.findings).toHaveLength(2);
  expect(f.looked).toEqual(["One Loudoun", "Blackout Wednesday"]);
  // The stand-in question carries the notes and is not a search.
  expect(f.asked[2].search).toBeFalsy();
  expect(f.asked[2].prompt).toContain("Notes on One Loudoun.");
  expect(f.logged.join(" ")).toMatch(/search.*429/i);
});

test("a search that finds nothing usable also falls back to the lookup", async () => {
  const f = fakes({ subjects: SUBJECTS, search: { findings: [] }, plain: FOUND });
  expect((await researchIdea("Crazy blackout Wednesday in One Loudoun", 40_000, f.deps))?.via).toBe("notes");
});

test("what the search leaves out is filled in from the reference notes", async () => {
  const onlyEvent = { findings: [FOUND.findings[1]] };
  const onlyPlace = { findings: [FOUND.findings[0]] };
  const f = fakes({ subjects: SUBJECTS, search: onlyEvent, plain: onlyPlace });
  const research = await researchIdea("Crazy blackout Wednesday in One Loudoun", 40_000, f.deps);
  expect(research?.via).toBe("search");
  // Both are known now, in the order the idea's subjects came in.
  expect(research?.findings.map((x) => x.name)).toEqual(["One Loudoun", "Blackout Wednesday"]);
  // Only the one that was missing is read up and asked about again.
  expect(f.looked).toEqual(["One Loudoun"]);
  expect(f.asked[2].prompt).toContain("One Loudoun");
  expect(f.asked[2].prompt).not.toContain("Blackout Wednesday");

  // If the notes add nothing, or fail, what the search found still stands.
  for (const plain of [{ findings: [] }, new Error("fetch failed")]) {
    const kept = await researchIdea("Crazy blackout Wednesday in One Loudoun", 40_000, fakes({ subjects: SUBJECTS, search: onlyEvent, plain }).deps);
    expect(kept?.via).toBe("search");
    expect(kept?.findings.map((x) => x.name)).toEqual(["Blackout Wednesday"]);
  }

  // And with no time left for the notes, the same.
  const late = fakes({ subjects: SUBJECTS, search: onlyEvent, plain: onlyPlace });
  const ask = late.deps.ask;
  late.deps.ask = async (options) => {
    if (options.search) late.tick(36_000);
    return ask(options);
  };
  expect((await researchIdea("Crazy blackout Wednesday in One Loudoun", 40_000, late.deps))?.findings.map((x) => x.name)).toEqual(["Blackout Wednesday"]);
  expect(late.looked).toEqual([]);
});

test("an idea that names nothing real is not researched at all", async () => {
  const f = fakes({ subjects: { subjects: [] }, search: FOUND });
  expect(await researchIdea("A shy robot learns to juggle", 40_000, f.deps)).toBeNull();
  expect(f.asked).toHaveLength(1);
  expect(f.looked).toEqual([]);
});

test("nothing found anywhere, or any failure, means carrying on without research", async () => {
  const boom = new Error("fetch failed");
  expect(await researchIdea("One Loudoun", 40_000, fakes({ subjects: boom }).deps)).toBeNull();
  expect(await researchIdea("One Loudoun", 40_000, fakes({ subjects: SUBJECTS, search: boom, plain: boom }).deps)).toBeNull();
  expect(await researchIdea("One Loudoun", 40_000, fakes({ subjects: SUBJECTS, search: boom, plain: { findings: [] } }).deps)).toBeNull();
  expect(await researchIdea("One Loudoun", 40_000, fakes({ subjects: "not an object", search: FOUND }).deps)).toBeNull();
});

test("research keeps to its time budget", async () => {
  // No time: no questions at all.
  const none = fakes({ subjects: SUBJECTS, search: FOUND });
  expect(await researchIdea("One Loudoun", 2000, none.deps)).toBeNull();
  expect(await researchIdea("   ", 40_000, none.deps)).toBeNull();
  expect(none.asked).toHaveLength(0);

  // Every question is given no more than the time left.
  const f = fakes({ subjects: SUBJECTS, search: FOUND });
  await researchIdea("One Loudoun", 12_000, f.deps);
  for (const a of f.asked) expect(a.timeoutMs).toBeLessThanOrEqual(12_000);

  // A search that used the budget up leaves no time for the fallback: stop there.
  const slow = fakes({ subjects: SUBJECTS, search: new Error("timed out"), plain: FOUND });
  const ask = slow.deps.ask;
  slow.deps.ask = async (options) => {
    if (options.search) slow.tick(39_000);
    return ask(options);
  };
  expect(await researchIdea("One Loudoun", 40_000, slow.deps)).toBeNull();
  expect(slow.looked).toEqual([]);
});

test("subjects are public places, events and things: never people or private homes", () => {
  const subjects = cleanSubjects([
    { name: "  One Loudoun ", kind: "place", where: " Ashburn, Virginia " },
    { name: "Priya Raman", kind: "person" },
    { name: "one loudoun", kind: "place" },
    { name: "42 Maple Street", kind: "place", where: "Ashburn" },
    { name: "Grandma's house", kind: "place" },
    { name: "lighthouse", kind: "place", where: "Michigan City, Indiana" },
    { name: "The Mall", kind: "place" },
    { name: "high school", kind: "place" },
    { name: "birthday party", kind: "event" },
    { name: "Blackout Wednesday", kind: "event" },
    { name: "x", kind: "place" },
    { name: 7, kind: "place" },
    "junk",
    { name: "Briar Woods High School", kind: "place" },
    { name: "Washington Commanders", kind: "thing" },
    { name: "Dulles Airport", kind: "place" },
  ]);
  expect(subjects).toEqual([
    { name: "One Loudoun", kind: "place", where: "Ashburn, Virginia" },
    { name: "Blackout Wednesday", kind: "event", where: "" },
    { name: "Briar Woods High School", kind: "place", where: "" },
    { name: "Washington Commanders", kind: "thing", where: "" },
  ]);
  expect(cleanSubjects("nope")).toEqual([]);
});

test("a plain noun names nothing, and nothing the idea does not name is looked up", () => {
  const robot = "A shy robot learns to juggle to impress the lighthouse keeper";
  // "The lighthouse" is no lighthouse in particular: not the word, and not a real one picked for it.
  expect(cleanSubjects([{ name: "lighthouse", kind: "place", where: "Michigan City, Indiana" }], robot)).toEqual([]);
  expect(cleanSubjects([{ name: "Michigan City East Pierhead Lighthouse", kind: "place", where: "Michigan City, Indiana" }], robot)).toEqual([]);
  expect(isPlainNoun("lighthouse")).toBe(true);
  expect(isPlainNoun("The high school")).toBe(true);
  expect(isPlainNoun("One Loudoun")).toBe(false);
  expect(isPlainNoun("Central Park")).toBe(false);
  // Named in the idea, however it was typed and however fully the model spells it out.
  expect(cleanSubjects([{ name: "One Loudoun", kind: "place", where: "Ashburn, Virginia" }], "crazy blackout wednesday in one loudoun")).toHaveLength(1);
  expect(cleanSubjects([{ name: "Dulles International Airport", kind: "place" }], "We nearly miss the flight at Dulles")).toHaveLength(1);
  expect(cleanSubjects([{ name: "Central Park", kind: "place" }], "A picnic in central park goes wrong")).toHaveLength(1);
  expect(cleanSubjects([{ name: "Sacré-Cœur", kind: "place" }], "Lost on the steps of Sacre-Coeur")).toHaveLength(1);
  expect(cleanSubjects([{ name: "Paris", kind: "place" }], "A picnic in central park goes wrong")).toEqual([]);
});

test("an idea made only of plain nouns is not researched, whatever the model offers", async () => {
  const offered = { subjects: [{ name: "lighthouse", kind: "place", where: "Michigan City, Indiana" }], when: "" };
  const f = fakes({ subjects: offered, search: FOUND });
  expect(await researchIdea("A shy robot learns to juggle to impress the lighthouse keeper", 40_000, f.deps)).toBeNull();
  expect(f.asked).toHaveLength(1);
  expect(f.looked).toEqual([]);
  // And the first question says so itself.
  expect(f.asked[0].system).toMatch(/by (its|their) own name/i);
  expect(f.asked[0].system).toMatch(/never guess which one/i);
});

test("findings are kept only for what was asked about, tidied and clipped", () => {
  const findings = cleanFindings(
    [
      { name: "one loudoun", about: " A **district**. [1] ", look: "x".repeat(900), details: ["a", " ", 3, "b", "c", "d", "e", "f"] },
      { name: "Somewhere Else", about: "Not asked for.", look: "", details: [] },
      { name: "Blackout Wednesday", about: "", look: "", details: [] },
      "junk",
    ],
    [ONE_LOUDOUN, BLACKOUT],
  );
  expect(findings).toHaveLength(1);
  expect(findings[0]).toMatchObject({ name: "One Loudoun", kind: "place", where: "Ashburn, Virginia", about: "A district." });
  expect(findings[0].look.length).toBeLessThanOrEqual(600);
  expect(findings[0].details).toEqual(["a", "b", "c", "d", "e"]);
  expect(cleanFindings({ nope: true }, [ONE_LOUDOUN])).toEqual([]);
  // A name given back with its number or its details still belongs to its subject.
  expect(cleanFindings([{ name: "1. One Loudoun (place, Ashburn, Virginia)", about: "A district.", look: "", details: [] }], [ONE_LOUDOUN, BLACKOUT])[0]?.name).toBe("One Loudoun");
});

const research: Research = { via: "search", findings: cleanFindings(FOUND.findings, [ONE_LOUDOUN, BLACKOUT]) };

test("the writer's brief gives each subject's facts and says how to use them", () => {
  const brief = researchBrief(research);
  expect(brief).toMatch(/^Researched background/);
  expect(brief).toMatch(/do not quote it/i);
  expect(brief).toContain("- One Loudoun (place, Ashburn, Virginia): An outdoor shopping, dining and entertainment district");
  expect(brief).toContain("What it looks like: Low brick and stone shopfronts");
  expect(brief).toContain("Worth drawing: String lights over the plaza; A barn-style events hall; Outdoor fire pits.");
  expect(brief).toContain("- Blackout Wednesday (event): The night before Thanksgiving");
  expect(researchBrief(null)).toBe("");
  expect(researchBrief({ via: "notes", findings: [] })).toBe("");
});

test("the look of a real place reaches the artist as plain description; events do not", () => {
  const note = placeNote(research);
  expect(note).toMatch(/^REAL PLACES IN THIS STORY/);
  expect(note).toMatch(/someone who knows (it|them) would recognise/i);
  expect(note).toMatch(/no shop names, brand names or logos/i);
  expect(note).toContain("- One Loudoun, Ashburn, Virginia: Low brick and stone shopfronts");
  expect(note).toContain("String lights over the plaza");
  expect(note).not.toContain("Blackout Wednesday");
  expect(placeNote(null)).toBe("");
  expect(placeNote({ via: "search", findings: [research.findings[1]] })).toBe("");
});

test("research for new pages adds to what the comic already knows", () => {
  const more: Research = { via: "notes", findings: [{ name: "Dulles Airport", kind: "place", where: "Virginia", about: "An airport.", look: "A swooping roof.", details: [] }] };
  expect(mergeResearch(research, more)?.findings.map((f) => f.name)).toEqual(["One Loudoun", "Blackout Wednesday", "Dulles Airport"]);
  expect(mergeResearch(research, null)).toBe(research);
  expect(mergeResearch(undefined, more)).toBe(more);
  expect(mergeResearch(undefined, null)).toBeUndefined();
  // The same subject looked up again replaces the old entry rather than doubling it.
  const again: Research = { via: "search", findings: [{ ...research.findings[0], look: "New look." }] };
  const merged = mergeResearch(research, again)!;
  expect(merged.findings).toHaveLength(2);
  expect(merged.findings.find((f) => f.name === "One Loudoun")?.look).toBe("New look.");
});
