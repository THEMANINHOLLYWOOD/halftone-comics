// Keeps the public playground affordable: a daily allowance per visitor and
// a daily spending cap for everyone together. The admin is never limited.

import { createHash } from "node:crypto";
import { updateJson } from "./store";

export interface DayLog {
  spent: number;
  runs: Record<string, number>;
}

export const PER_VISITOR = Number(process.env.LAB_PER_VISITOR || 20);
export const DAILY_USD = Number(process.env.LAB_DAILY_USD || 10);

export function visitorOf(request: Request): string {
  const ip = request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  return createHash("sha256")
    .update(`${process.env.COMIC_SECRET || "lab"}:${ip}`)
    .digest("hex")
    .slice(0, 16);
}

const today = () => new Date().toISOString().slice(0, 10);
const pathFor = (day: string) => `lab/limits/${day}.json`;

export class LimitError extends Error {}

/** Count one run before it starts. Throws when the visitor or the day has had enough. */
export async function takeRun(visitor: string, cost: number, admin: boolean): Promise<void> {
  await updateJson<DayLog>(pathFor(today()), { spent: 0, runs: {} }, (log) => {
    const mine = log.runs[visitor] ?? 0;
    if (!admin) {
      if (mine >= PER_VISITOR) throw new LimitError(`That's today's ${PER_VISITOR} free tries. Come back tomorrow.`);
      if (log.spent + cost > DAILY_USD) throw new LimitError("The playground has used today's budget. Come back tomorrow.");
    }
    return { spent: Math.round((log.spent + cost) * 10000) / 10000, runs: { ...log.runs, [visitor]: mine + 1 } };
  });
}

/** Correct the day's total once the real cost is known. Never holds anything up. */
export async function settleRun(estimated: number, actual: number): Promise<void> {
  if (Math.abs(actual - estimated) < 0.002) return;
  try {
    await updateJson<DayLog>(pathFor(today()), { spent: 0, runs: {} }, (log) => ({ ...log, spent: Math.max(0, Math.round((log.spent - estimated + actual) * 10000) / 10000) }));
  } catch {
    // The estimate stands.
  }
}

export async function triesLeft(visitor: string, admin: boolean): Promise<number> {
  if (admin) return 999;
  const { readJson } = await import("../storage");
  const log = (await readJson<DayLog>(pathFor(today())))?.data;
  return Math.max(0, PER_VISITOR - (log?.runs[visitor] ?? 0));
}
