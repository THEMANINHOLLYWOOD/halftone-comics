import { NextResponse } from "next/server";
import { agentPrompt, agentSystem, AGENT_SCHEMA, emptyPromise, fallbackPlan, readPlan, type AgentContext, type AgentPlan, type AgentTurn } from "@/lib/agent";
import { apiKey, askJson, MODELS } from "@/lib/gemini";

export const maxDuration = 60;

const clip = (value: unknown, limit: number) => (typeof value === "string" ? value.slice(0, limit) : "");

/** What the client said about where they are, kept to sane sizes. */
function readContext(raw: unknown): AgentContext {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = <T,>(value: unknown, limit: number, map: (item: Record<string, unknown>) => T | null): T[] =>
    (Array.isArray(value) ? value : []).slice(0, limit).map((v) => (v && typeof v === "object" ? map(v as Record<string, unknown>) : null)).filter((v): v is T => v !== null);
  const where = ["shelf", "reading", "editing", "gallery"].includes(body.where as string) ? (body.where as AgentContext["where"]) : "shelf";
  const c = body.comic && typeof body.comic === "object" ? (body.comic as Record<string, unknown>) : null;
  const kind = c && ["cover", "page", "back"].includes(c.pageKind as string) ? (c.pageKind as "cover" | "page" | "back") : undefined;
  return {
    name: clip(body.name, 40) || undefined,
    where,
    comic:
      c && typeof c.id === "string"
        ? {
            id: clip(c.id, 120),
            title: clip(c.title, 120),
            style: clip(c.style, 60),
            page: clip(c.page, 40) || undefined,
            pageKind: kind,
            pages: Math.max(0, Math.min(40, Math.round(Number(c.pages) || 0))),
            busy: !!c.busy,
            editable: !!c.editable,
          }
        : undefined,
    circles: Math.max(0, Math.min(20, Math.round(Number(body.circles) || 0))),
    files: (Array.isArray(body.files) ? body.files : []).filter((f): f is string => typeof f === "string").slice(0, 12).map((f) => f.slice(0, 120)),
    styles: list(body.styles, 80, (s) => (typeof s.id === "string" && typeof s.name === "string" ? { id: s.id.slice(0, 60), name: s.name.slice(0, 40) } : null)),
    comics: list(body.comics, 60, (s) => (typeof s.id === "string" && typeof s.title === "string" ? { id: s.id.slice(0, 120), title: s.title.slice(0, 80) } : null)),
    people: (Array.isArray(body.people) ? body.people : []).filter((p): p is string => typeof p === "string").slice(0, 12).map((p) => p.slice(0, 40)),
  };
}

/** The studio's one chat: what someone said, turned into a reply, steps to take and three next steps. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { turns?: unknown; context?: unknown };
  const context = readContext(body.context);
  const turns: AgentTurn[] = (Array.isArray(body.turns) ? body.turns : [])
    .filter((t): t is AgentTurn => !!t && typeof t === "object" && (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .slice(-12);
  const last = [...turns].reverse().find((t) => t.role === "user")?.text ?? "";
  if (!apiKey()) return NextResponse.json(fallbackPlan(last, context));
  try {
    const [hydrogen, flash, lite] = MODELS.text;
    const models = [flash, lite, hydrogen].filter(Boolean);
    let plan: AgentPlan | null = null;
    // Models now and then describe the comics they set up and forget to list
    // them; ask once more, firmly, before answering with an empty promise.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const raw = await askJson({
        system: agentSystem(context) + (attempt ? "\nYour last answer described work but listed no actions. List every action now." : ""),
        prompt: agentPrompt(turns),
        schema: AGENT_SCHEMA,
        timeoutMs: attempt ? 16_000 : 22_000,
        models,
      });
      plan = readPlan(raw, context);
      if (!emptyPromise(plan, last)) break;
    }
    if (plan && emptyPromise(plan, last)) return NextResponse.json(fallbackPlan(last, context));
    return NextResponse.json(plan ?? fallbackPlan(last, context));
  } catch (error) {
    console.warn("[agent] falling back:", (error as Error)?.message ?? error);
    return NextResponse.json(fallbackPlan(last, context));
  }
}
