// The studio's one chat. Whatever someone asks (make a comic, change a page,
// try another style, show me everything) is turned into a short answer, the
// steps the studio should take, and three next steps to offer as buttons.
// The rules for reading the model's answer live here, with no network in
// them, so the server and the tests agree on them.

export type GoTo = "gallery" | "shelf" | "people" | "tour" | "details" | "maker" | "next" | "prev" | "comic" | "read" | "edit" | "share";

export type AgentAction =
  /** A new comic. `style` may be "new": the style made in the same answer. */
  | { type: "make"; title?: string; idea: string; style: string; pages: number }
  /** Redraw the sheet in view with this change (pointing at anything circled on it). */
  | { type: "edit"; note: string }
  /** Draw the sheet in view again, fresh. */
  | { type: "retake" }
  /** The whole comic again in another style, as a comic of its own. */
  | { type: "restyle"; style: string }
  /** A comic of its own with a whole new story from the same material. */
  | { type: "restory"; style?: string }
  /** More pages at the end of the comic in view. */
  | { type: "more"; pages: number; note: string }
  /** A style of their own, for everyone to try on. */
  | { type: "style"; name: string; look: string }
  /** Somewhere in the studio. */
  | { type: "go"; to: GoTo; comic?: string };

export interface AgentTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AgentContext {
  /** What they go by, if they said. */
  name?: string;
  where: "shelf" | "reading" | "editing" | "gallery";
  comic?: {
    id: string;
    title: string;
    style: string;
    /** "Page 2 of 4", "Cover", "Back cover". */
    page?: string;
    pageKind?: "cover" | "page" | "back";
    pages: number;
    /** Drawing right now: nothing new can start on it. */
    busy: boolean;
    /** Has its words saved, so it can be changed. */
    editable: boolean;
  };
  /** How many spots are circled on the page in view. */
  circles: number;
  /** Files sent with the message, by name. */
  files: string[];
  styles: { id: string; name: string }[];
  comics: { id: string; title: string }[];
  people: string[];
}

export interface AgentPlan {
  reply: string;
  actions: AgentAction[];
  suggestions: string[];
}

export const MAX_MAKES = 4;
const GO: GoTo[] = ["gallery", "shelf", "people", "tour", "details", "maker", "next", "prev", "comic", "read", "edit", "share"];

/** What the model is asked to answer with. */
export const AGENT_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string", description: "One or two short, warm sentences in plain words." },
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["make", "edit", "retake", "restyle", "restory", "more", "style", "go"] },
          title: { type: "string" },
          idea: { type: "string" },
          style: { type: "string" },
          pages: { type: "integer" },
          note: { type: "string" },
          name: { type: "string" },
          look: { type: "string" },
          to: { type: "string", enum: GO },
          comic: { type: "string" },
        },
        required: ["type"],
      },
    },
    suggestions: { type: "array", items: { type: "string" }, description: "Exactly three next steps, each up to five words." },
  },
  required: ["reply", "actions", "suggestions"],
};

export function agentSystem(context: AgentContext): string {
  const where =
    context.where === "editing" && context.comic
      ? `They are changing "${context.comic.title}", looking at ${context.comic.page ?? "a page"} (in the ${context.comic.style} style).`
      : context.where === "reading" && context.comic
        ? `They are reading "${context.comic.title}" (${context.comic.style} style), at ${context.comic.page ?? "the cover"}.`
        : context.where === "gallery"
          ? "They are looking at all the comics."
          : context.comic
            ? `They are on the shelf, with "${context.comic.title}" in front.`
            : "They are on the shelf.";
  return [
    "You are the studio assistant inside a comic-making website. You turn anything people say into comics, edits and moves around the site.",
    "People of every age use it, many not technical: answer in one or two short, friendly sentences, plain words, no jargon, no lists, no emoji.",
    where,
    context.comic && !context.comic.editable ? "This comic is one of the old classics and cannot be changed; offer to make a new one instead." : "",
    context.comic?.busy ? "This comic is being drawn right now: changes to it have to wait until it finishes." : "",
    context.circles ? `They circled ${context.circles} spot${context.circles > 1 ? "s" : ""} on the page: an edit note should say what to do with "the circled area".` : "",
    context.files.length ? `They attached: ${context.files.join(", ")}. Use them as the material for what they ask (a screenplay is adapted scene by scene; a video becomes panels, with new camera angles of the same place).` : "",
    `Styles (use these ids): ${context.styles.map((s) => `${s.id} = ${s.name}`).join("; ")}.`,
    context.comics.length ? `Comics on the site (id = title): ${context.comics.map((c) => `${c.id} = ${c.title}`).join("; ")}.` : "",
    context.people.length ? `Here right now: ${context.people.join(", ")}.` : "Nobody else is here right now.",
    "Actions you can take:",
    `- make: a new comic. idea = the story to tell, as rich as you can from what they said; style = a style id; pages = story pages (4 unless they say). Several comics at once: one make each, at most ${MAX_MAKES}, each with its own storyline and style when they ask for variety.`,
    "- edit: redraw the page in view; note = exactly what should change, in clear words for an artist.",
    "- retake: draw the page in view again, fresh, with no change.",
    "- restyle: the whole comic in view again in another style (a new copy; the original stays). style = a style id.",
    "- restory: a new comic with a whole new story from the same material as the one in view. style optional.",
    "- more: add pages to the end of the comic in view. pages = how many (1 to 6), note = what happens.",
    '- style: make a new style everyone can use. name = 1 to 3 words, look = a vivid description of how it is drawn, coloured and printed. To make a comic in it in the same answer, give that make style "new".',
    "- go: move around. to = gallery (all comics), shelf, people (who is here), tour (a walkthrough of the site), details (the full editor: panels, words, layers), maker (the detailed make form), next or prev (page), comic (open one: give its id in comic), read (open the comic in front as a book), edit (start changing the comic in view), share.",
    "Only take actions they asked for or plainly want. A question gets an answer and no action. Never invent ids.",
    "Making comics and redrawing use image credits: the site shows each new comic as a card with a Make button, so propose them as actions and say in the reply that they are ready below to press Make (never that they are made or started). Whenever the reply talks about comics you set up, the actions must hold one make for each.",
    "suggestions: exactly three short next steps they would most likely want now, written as their own request (each is sent as their message when tapped), up to five words each, different from each other and fitting where they are.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The conversation, newest last, as the prompt. */
export function agentPrompt(turns: AgentTurn[]): string {
  const recent = turns.slice(-12);
  return recent.map((t) => `${t.role === "user" ? "Them" : "You"}: ${t.text.slice(0, 2000)}`).join("\n") + "\nYou:";
}

const clip = (value: unknown, limit: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "");
const count = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(Math.max(n, min), max) : fallback;
};

/** A style the model named, as one of the ids offered (by id, then by name). */
export function pickStyle(value: unknown, styles: { id: string; name: string }[], fallback: string): string {
  const raw = clip(value, 80).toLowerCase();
  if (!raw) return fallback;
  if (raw === "new") return "new";
  const byId = styles.find((s) => s.id.toLowerCase() === raw);
  if (byId) return byId.id;
  const byName = styles.find((s) => s.name.toLowerCase() === raw) ?? styles.find((s) => raw.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(raw));
  return byName?.id ?? fallback;
}

/** Three next steps that fit where they are, for when the model gives fewer. */
export function defaultSuggestions(context: AgentContext): string[] {
  if (context.where === "editing" && context.comic) {
    return context.circles
      ? ["Change what I circled", "Make it more dramatic", "Fix faces and hands"]
      : ["Make it more dramatic", "Try a different style", "Next page"];
  }
  if (context.where === "reading" && context.comic) return ["Change this page", "New story, same idea", "Try a different style"];
  if (context.where === "gallery") return ["Make a comic", "Surprise me", "Make my own style"];
  return ["Make a comic", "Make my own style", "Show all comics"];
}

/** The model's answer, made safe to act on: only known steps, known ids, sane numbers. */
export function readPlan(raw: unknown, context: AgentContext): AgentPlan {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fallbackStyle = context.styles.find((s) => s.id === "prestige")?.id ?? context.styles[0]?.id ?? "prestige";
  const actions: AgentAction[] = [];
  let makes = 0;
  const comic = context.comic;
  const canChange = !!comic && comic.editable && !comic.busy;
  for (const item of Array.isArray(body.actions) ? body.actions.slice(0, 8) : []) {
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    switch (a.type) {
      case "make": {
        const idea = clip(a.idea, 4000);
        if ((!idea && !context.files.length) || makes >= MAX_MAKES) break;
        makes += 1;
        const title = clip(a.title, 80);
        actions.push({ type: "make", ...(title ? { title } : {}), idea, style: pickStyle(a.style, context.styles, fallbackStyle), pages: count(a.pages, 1, 12, 4) });
        break;
      }
      case "edit": {
        const note = clip(a.note, 1000);
        if (note && canChange && comic.page) actions.push({ type: "edit", note });
        break;
      }
      case "retake":
        if (canChange && comic.page) actions.push({ type: "retake" });
        break;
      case "restyle":
        if (comic?.editable && !comic.busy) actions.push({ type: "restyle", style: pickStyle(a.style, context.styles, fallbackStyle) });
        break;
      case "restory":
        if (comic?.editable && !comic.busy) {
          const style = clip(a.style, 80) ? pickStyle(a.style, context.styles, comic.style) : undefined;
          actions.push({ type: "restory", ...(style ? { style } : {}) });
        }
        break;
      case "more":
        if (canChange) actions.push({ type: "more", pages: count(a.pages, 1, 6, 2), note: clip(a.note, 1000) });
        break;
      case "style": {
        const name = clip(a.name, 40);
        const look = clip(a.look, 800);
        if (name && look && !actions.some((x) => x.type === "style")) actions.push({ type: "style", name, look });
        break;
      }
      case "go": {
        const to = GO.includes(a.to as GoTo) ? (a.to as GoTo) : null;
        if (!to) break;
        if (to === "comic") {
          const id = clip(a.comic, 120);
          if (context.comics.some((c) => c.id === id)) actions.push({ type: "go", to, comic: id });
          break;
        }
        actions.push({ type: "go", to });
        break;
      }
    }
  }
  // A make in a "new" style needs that style made in the same answer.
  const hasStyle = actions.some((a) => a.type === "style");
  for (const a of actions) if (a.type === "make" && a.style === "new" && !hasStyle) a.style = fallbackStyle;

  const offered = (Array.isArray(body.suggestions) ? body.suggestions : []).map((s) => clip(s, 48)).filter(Boolean);
  const suggestions = [...new Set([...offered, ...defaultSuggestions(context)])].slice(0, 3);
  const reply = clip(body.reply, 600) || (actions.length ? "Here you go." : "I can make comics, change pages, try new styles and show you around. What would you like?");
  return { reply, actions, suggestions };
}

/** They asked for something to be made or changed (as opposed to a question). */
export function asksForWork(text: string): boolean {
  return /\b(make|makes|making|create|draw|redraw|start|generate|give me|do|turn|change|fix|add|try|restyle|remake|again|another|new)\b/i.test(text);
}

/** The answer talks about work it set up, but carries no steps: worth asking again. */
export function emptyPromise(plan: AgentPlan, said: string): boolean {
  if (plan.actions.length) return false;
  return asksForWork(said) && /\b(set up|setting up|made|making|created|creating|ready|started|starting|drawing|here (is|are))\b/i.test(plan.reply);
}

/** When the model cannot be reached: changing a page, what they typed is the change; anywhere else, it is a comic to make. */
export function fallbackPlan(text: string, context: AgentContext): AgentPlan {
  const said = text.trim();
  const comic = context.comic;
  if (context.where === "editing" && comic?.editable && !comic.busy && comic.page && said) {
    return { reply: `Redrawing ${comic.page.toLowerCase()} with that change.`, actions: [{ type: "edit", note: said.slice(0, 1000) }], suggestions: defaultSuggestions(context) };
  }
  if (!said && !context.files.length) return { reply: "What should we make?", actions: [], suggestions: defaultSuggestions(context) };
  const style = context.styles.find((s) => s.id === "prestige")?.id ?? context.styles[0]?.id ?? "prestige";
  // "One in Prestige, one in Noir": a comic for each style they named.
  const lower = said.toLowerCase();
  const named = context.styles.filter((s) => s.name.length > 2 && lower.includes(s.name.toLowerCase())).slice(0, MAX_MAKES);
  const styles = named.length ? named.map((s) => s.id) : [style];
  const idea = said.slice(0, 4000);
  const many = styles.length > 1;
  return {
    reply: many ? `Here are ${styles.length} comics from that, ready below. Press Make when you are ready.` : "Here is a comic from that, ready below. Press Make when you are ready.",
    actions: styles.map((id) => ({ type: "make" as const, idea: many ? `${idea} (tell a story of its own, different from the others)` : idea, style: id, pages: 4 })),
    suggestions: ["Make it 6 pages", "Try a different style", "Make 3 versions"],
  };
}

/** Steps that spend image credits or make new comics, which wait for a press of Make. */
export const needsGo = (action: AgentAction) => action.type === "make" || action.type === "restyle" || action.type === "restory" || action.type === "more";
