// The live techniques feed: the hand-picked techniques in ./showcase plus new
// ones a daily job finds on the web. Each new one is written in our own
// words, credited with a link, checked for safety and quality, and shown with
// an example we make ourselves (never someone else's picture).

import { askJson } from "../gemini";
import { readJson } from "../storage";
import { warmExamples, type WarmReport } from "./examples";
import { showcaseFor, type Showcase } from "./showcase";
import { updateJson } from "./store";

export interface TechniqueStore {
  items: Showcase[];
  runs: { at: string; found: number; added: number; spent: number; note?: string }[];
}

const PATH = "lab/techniques.json";
const EMPTY: TechniqueStore = { items: [], runs: [] };

/** Tools a found technique may use: ones that need no upload, or work on our sample picture. */
const AUTO_TOOLS = ["create", "vector", "scene", "cutout", "layers", "depth", "edit", "translate"] as const;
const NEEDS_SAMPLE = new Set(["scene", "cutout", "layers", "depth", "edit"]);

export async function readTechniques(): Promise<TechniqueStore> {
  return (await readJson<TechniqueStore>(PATH))?.data ?? EMPTY;
}

/** Newest first: what the job found, then the hand-picked ones. */
export async function feed(): Promise<Showcase[]> {
  const store = await readTechniques();
  return [...store.items, ...showcaseFor("feed")].sort((a, b) => (b.added ?? "").localeCompare(a.added ?? ""));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const FIND_SYSTEM = `You scout the web for new, genuinely useful techniques people are sharing for Google's image model Nano Banana 3 (gemini-nano-banana-3). Look at posts, threads and articles from the past seven days.
Answer only with JSON: {"items":[{"title":string,"line":string,"prompt":string,"tool":string,"credit_name":string,"credit_handle":string,"url":string}]}
- title: 2 to 6 words. line: one plain sentence, in your own words, on what the technique does and why it is impressive. Never copy the author's text.
- prompt: a complete prompt of your own (not copied) that shows the technique in one run, about one subject that is not a real person, brand or logo.
- tool: one of create, vector, scene, cutout, layers, depth, edit, translate. Use scene, cutout, layers, depth or edit only if the technique works on an existing photo.
- url: the https address of the original post or article. credit_name: who shared it.
- Up to 6 items, the most impressive first. Skip ads, giveaways, prompt packs for sale, and anything about real people's likeness.`;

const CHECK_SYSTEM = `You review a technique before it goes on a public, family-friendly gallery about an image model. Answer only with JSON: {"ok":boolean,"quality":number,"reason":string}
ok is false for anything sexual, hateful, violent, about a real person's likeness, copying a brand, logo or artist's characters, unsafe, an ad, or not really a technique. quality is 1 to 10: how new, useful and visually striking it is.`;

export interface DiscoverReport {
  found: number;
  added: string[];
  rejected: string[];
  examples?: WarmReport;
}

export async function discover(options: { untilMs: number; maxNew?: number; budgetUsd?: number }): Promise<DiscoverReport> {
  const maxNew = options.maxNew ?? 3;
  const store = await readTechniques();
  const known = [...store.items, ...showcaseFor("feed")];
  const knownTitles = new Set(known.map((k) => norm(k.title)));
  const knownUrls = new Set(known.map((k) => k.credit?.url).filter(Boolean) as string[]);
  const report: DiscoverReport = { found: 0, added: [], rejected: [] };

  const answer = await askJson({
    prompt: `Today is ${new Date().toISOString().slice(0, 10)}. Already listed: ${known.map((k) => k.title).join("; ")}. Find new Nano Banana 3 techniques.`,
    system: FIND_SYSTEM,
    schema: { type: "object" },
    timeoutMs: 90_000,
    search: true,
  });
  const raw = Array.isArray(answer.items) ? (answer.items as Record<string, unknown>[]) : [];
  report.found = raw.length;
  const fresh: Showcase[] = [];
  for (const it of raw) {
    if (fresh.length >= maxNew) break;
    const title = String(it.title ?? "").trim().slice(0, 60);
    const line = String(it.line ?? "").trim().slice(0, 240);
    const prompt = String(it.prompt ?? "").trim().slice(0, 1500);
    const url = String(it.url ?? "").trim();
    const tool = String(it.tool ?? "create") as (typeof AUTO_TOOLS)[number];
    if (!title || !line || !prompt || !/^https:\/\/[^\s]+$/.test(url) || url.length > 300) continue;
    if (!AUTO_TOOLS.includes(tool)) continue;
    if (knownTitles.has(norm(title)) || knownUrls.has(url)) continue;
    let verdict: Record<string, unknown> = {};
    try {
      verdict = await askJson({ prompt: JSON.stringify({ title, line, prompt, url }), system: CHECK_SYSTEM, schema: { type: "object" }, timeoutMs: 30_000 });
    } catch {
      report.rejected.push(`${title}: no review`);
      continue;
    }
    if (verdict.ok !== true || Number(verdict.quality ?? 0) < 7) {
      report.rejected.push(`${title}: ${String(verdict.reason ?? "low quality").slice(0, 120)}`);
      continue;
    }
    const handle = String(it.credit_handle ?? "").trim().slice(0, 40);
    fresh.push({
      id: `auto-${Date.now().toString(36)}-${fresh.length}`,
      page: "feed",
      title,
      line,
      model: "nano",
      tool,
      prompt,
      from: NEEDS_SAMPLE.has(tool) ? "nano-create" : undefined,
      credit: { name: String(it.credit_name ?? "the web").trim().slice(0, 60), handle: handle || undefined, url },
      added: new Date().toISOString(),
    });
    knownTitles.add(norm(title));
  }

  if (fresh.length) {
    report.examples = await warmExamples({ entries: fresh, budgetUsd: options.budgetUsd ?? 0.5, untilMs: options.untilMs });
    // Only keep the ones whose example worked: no example, no card.
    const kept = fresh.filter((f) => report.examples!.made.includes(f.id));
    report.added = kept.map((k) => k.title);
    await updateJson<TechniqueStore>(PATH, EMPTY, (cur) => ({
      items: [...kept, ...cur.items].slice(0, 120),
      runs: [{ at: new Date().toISOString(), found: report.found, added: kept.length, spent: report.examples!.spent }, ...cur.runs].slice(0, 60),
    }));
  } else {
    await updateJson<TechniqueStore>(PATH, EMPTY, (cur) => ({ ...cur, runs: [{ at: new Date().toISOString(), found: report.found, added: 0, spent: 0, note: report.rejected.slice(0, 3).join(" | ") }, ...cur.runs].slice(0, 60) }));
  }
  return report;
}
