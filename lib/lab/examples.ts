// Makes each showcase entry's example once and keeps it. Runs only from the
// protected daily job (or when the admin warms it), never on a page visit.

import sharp from "sharp";
import { readJson } from "../storage";
import { runLab, type RunInput, type RunOutput } from "./run";
import { SHOWCASE, type Showcase } from "./showcase";
import { updateJson } from "./store";

export interface Example {
  outputs: RunOutput[];
  model: string;
  usd: number;
  ms: number;
  at: string;
}

export type Examples = Record<string, Example>;

const PATH = "lab/examples/index.json";

export async function readExamples(): Promise<Examples> {
  return (await readJson<Examples>(PATH))?.data ?? {};
}

/** A painted circle as a transparent PNG, for mark and markup examples. */
async function circleMark([cx, cy, r]: [number, number, number]): Promise<string> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><circle cx="${cx * 1024}" cy="${cy * 1024}" r="${r * 1024}" fill="#ffffff"/></svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** The first plain picture an example made: what a later example works on. */
export function mainImage(e: Example | undefined): string | undefined {
  return e?.outputs.find((o) => o.kind === "image")?.url;
}

export interface WarmReport {
  made: string[];
  failed: { id: string; error: string }[];
  spent: number;
  left: number;
}

/** Make missing examples in order, within a time and money budget. */
export async function warmExamples(options: { entries?: Showcase[]; budgetUsd: number; untilMs: number; only?: string[] }): Promise<WarmReport> {
  const entries = (options.entries ?? SHOWCASE).filter((s) => !s.noExample && (!options.only || options.only.includes(s.id)));
  const report: WarmReport = { made: [], failed: [], spent: 0, left: 0 };
  let examples = await readExamples();
  const all = [...SHOWCASE, ...(options.entries ?? [])];
  for (const s of entries) {
    if (examples[s.id]) continue;
    if (Date.now() > options.untilMs - 70_000 || report.spent >= options.budgetUsd) {
      report.left += 1;
      continue;
    }
    let src: string | undefined;
    if (s.from) {
      src = mainImage(examples[s.from]);
      if (!src) {
        const dep = all.find((x) => x.id === s.from);
        if (!dep || examples[s.from] === undefined) {
          report.left += 1;
          continue;
        }
      }
    }
    const input: RunInput = {
      model: s.model,
      tool: s.tool,
      prompt: s.prompt,
      aspect: s.aspect,
      scene: s.scene,
      palette: s.palette,
      font: s.font,
      search: s.search,
      src,
      mark: s.circle ? await circleMark(s.circle) : undefined,
    };
    try {
      const r = await runLab(input, AbortSignal.timeout(Math.max(30_000, options.untilMs - Date.now() - 10_000)));
      report.spent += r.usd;
      report.made.push(s.id);
      const example: Example = { outputs: r.outputs, model: s.model, usd: r.usd, ms: r.ms, at: new Date().toISOString() };
      examples = await updateJson<Examples>(PATH, {}, (cur) => ({ ...cur, [s.id]: example }));
    } catch (error) {
      report.failed.push({ id: s.id, error: error instanceof Error ? error.message.slice(0, 300) : String(error) });
    }
  }
  return report;
}
