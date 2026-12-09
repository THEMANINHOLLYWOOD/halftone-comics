// Drawing one sheet with whichever artist (image model) was chosen.
//
// A model can be reached more than one way. Each is tried in order:
//   openai   OpenAI directly, with OPENAI_API_KEY (bills your OpenAI account)
//   gemini   Gemini directly, with GEMINI_API_KEY (bills your Google account)
//   gateway  Vercel AI Gateway, authenticated by the deployment (bills AI
//            Gateway credits; most models need paid credits)
// A route is skipped only when it is refused for access or billing reasons
// (out of credits, key rejected, free tier); any other failure stops there
// and is reported, so the pipeline can retry it. When every route is refused
// the message names each one and its real reason. The artist is never changed
// for another one here: that is the person's choice.
//
// Every failed route is logged with console.error (artist, route, HTTP status,
// the provider's error code and the start of its message; never keys or the
// prompt), so the real cause is in the server log.

import { createOpenAI } from "@ai-sdk/openai";
import { generateImage, generateText } from "ai";
import { artistRoutes, getArtist, type Artist, type ArtistRoute } from "./artists";
import type { Usage } from "./costs";
import { apiKey, generateImage as geminiImage, image as geminiImagePart, isTransient, text as geminiText } from "./gemini";

export interface Reference {
  label: string;
  data: Buffer;
}

export interface Drawn {
  data: Buffer;
  mime: string;
  artist: string;
  route: ArtistRoute;
  /** The tokens the API said this drawing took, when it said (see ./costs.ts). */
  usage?: Usage;
}

/** The AI SDK's usage, in the shape costs are counted in. */
function usageOf(usage: { inputTokens?: number; outputTokens?: number } | undefined): Usage | undefined {
  if (!usage || (usage.inputTokens === undefined && usage.outputTokens === undefined)) return undefined;
  return { inTokens: usage.inputTokens, outTokens: usage.outputTokens };
}

export function serverKeys() {
  return { openai: !!process.env.OPENAI_API_KEY, gemini: !!apiKey() };
}

export type Aspect = "portrait" | "landscape";
const SIZES: Record<Aspect, `${number}x${number}`> = { portrait: "1024x1536", landscape: "1536x1024" };
const RATIOS: Record<Aspect, `${number}:${number}`> = { portrait: "2:3", landscape: "3:2" };

// ── Why a drawing failed ────────────────────────────────────────────────────

/** What a provider said when it failed, wherever the SDK that raised the error put it. */
export interface Facts {
  /** HTTP status, 0 when there was none (the network, a timeout, our own check). */
  status: number;
  type: string;
  code: string;
  message: string;
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : null;

/** A JSON body, when that is what the text is. Google answers with a list of one. */
function parsed(text: unknown): Record<string, unknown> | null {
  if (typeof text !== "string" || !/^\s*[[{]/.test(text)) return null;
  try {
    const value: unknown = JSON.parse(text);
    return record(Array.isArray(value) ? value[0] : value);
  } catch {
    return null;
  }
}

/** The provider's own error object: `{ error: { message, type, code } }`, however deeply the SDK nested it. */
function providerError(e: Record<string, unknown>): Record<string, unknown> | null {
  for (const holder of [e.data, e.error, parsed(e.responseBody), parsed(e.body), parsed(e.message)]) {
    let found = record(holder);
    while (found && record(found.error)) found = record(found.error);
    if (found && (typeof found.message === "string" || typeof found.code === "string" || typeof found.type === "string")) return found;
  }
  return null;
}

const word = (value: unknown) => (typeof value === "string" ? value.slice(0, 60) : "");

/** The status, error type, error code and message of a failure, read from the provider's own answer. */
export function errorFacts(error: unknown, depth = 0): Facts {
  const e = record(error);
  if (!e) return { status: 0, type: "", code: "", message: error === undefined || error === null ? "" : String(error) };
  const said = providerError(e);
  // Google answers with a numeric code (the status), the code's name in `status`, and the exact reason in `details`.
  const numeric = typeof said?.code === "number" ? said.code : 0;
  const detailed = (Array.isArray(said?.details) ? said.details : []).map((detail) => word(record(detail)?.reason)).find(Boolean);
  const status = Number(e.statusCode ?? e.status ?? (typeof e.code === "number" ? e.code : 0)) || numeric || 0;
  const own: Facts = {
    status,
    type: word(said?.type) || word(e.type),
    code: numeric ? detailed || word(said?.status) : word(said?.code),
    message: (typeof said?.message === "string" ? said.message : String(e.message ?? ""))
      // Colour codes meant for a terminal, and the status some SDKs put in front.
      .replace(/\u001b\[[0-9;]*m/g, "")
      .replace(new RegExp(`^${status}\\s+`), ""),
  };
  if (own.status || own.type || own.code || depth >= 3) return own;
  // An error that only wraps another one ("Failed after 1 attempt") says nothing itself.
  const inner = e.cause === undefined ? null : errorFacts(e.cause, depth + 1);
  if (inner && (inner.status || inner.type || inner.code)) return inner;
  // With nothing else to go on, what kind of error it calls itself.
  const name = word(e.name);
  return name && name !== "Error" ? { ...own, type: name } : own;
}

/**
 * A refusal: the route said no because of who is asking (the account, the key,
 * the plan), not because of what was asked. Waiting will not change it, but
 * another route may still work.
 */
export type Refusal = "credits" | "key" | "unverified" | "model" | "free-tier" | "access";

export function refusalOf(route: ArtistRoute, error: unknown): Refusal | null {
  const { status, type, code, message } = errorFacts(error);
  if (route === "openai") {
    if (status === 401 || /invalid_api_key|incorrect api key/i.test(`${code} ${message}`)) return "key";
    if (/insufficient_quota|credit_balance|billing_hard_limit|billing_not_active/i.test(`${type} ${code}`)) return "credits";
    if (status === 402 || /no credits remaining|exceeded your current quota|billing hard limit|account is not active/i.test(message)) return "credits";
    if (/must be verified|verify organization/i.test(message)) return "unverified";
    if (status === 403) return /model/i.test(`${code} ${message}`) ? "model" : "access";
    return null;
  }
  if (route === "gemini") {
    // "limit: 0": the plan has no allowance at all for this model. Other 429s are real rate limits.
    if (status === 429 && /limit:\s*0\b/i.test(message)) return "free-tier";
    if (status === 401 || /api key not valid|api_key_invalid|invalid api key|api key (was|is) (reported|expired|leaked)/i.test(`${code} ${message}`)) return "key";
    if (status === 402) return "credits";
    if (status === 403) return /api key|credential/i.test(message) ? "key" : "access";
    return null;
  }
  if (status === 402 || /free tier users|paid credits|insufficient (funds|credits|balance)|top[- ]up|add credits/i.test(message)) return "credits";
  // The AI SDK swaps the gateway's own "not signed in" for an error with no status at all.
  if (status === 401 || /authentication/i.test(type) || /unauthenticated request to ai gateway/i.test(message)) return "key";
  if (status === 403 || type === "forbidden") return "access";
  return null;
}

/** One route that refused, and what it said. */
export interface Refused {
  route: ArtistRoute;
  refusal: Refusal;
  facts: Facts;
}

const SERVICE: Record<ArtistRoute, string> = { openai: "OpenAI", gemini: "Gemini", gateway: "Vercel AI Gateway" };

const REASONS: Record<ArtistRoute, Partial<Record<Refusal, string>>> = {
  openai: {
    credits: "your OpenAI account is out of credits (add credits at platform.openai.com, Billing)",
    key: "OpenAI rejected the API key (check OPENAI_API_KEY)",
    unverified: "your OpenAI organisation is not verified for image models (verify it at platform.openai.com, Settings, Organization)",
    model: "your OpenAI account is not allowed to use this model",
  },
  gemini: {
    "free-tier": "your Gemini key is on the free tier, which cannot draw images (turn on billing in Google AI Studio)",
    credits: "your Gemini key's billing needs attention (check it in Google AI Studio)",
    key: "Gemini rejected the API key (check GEMINI_API_KEY)",
  },
  gateway: {
    credits: "Vercel AI Gateway needs paid credits (add them under AI Gateway in your Vercel dashboard)",
    key: "Vercel AI Gateway did not accept this site's sign-in (check AI_GATEWAY_API_KEY)",
  },
};

const REMOVED = "[removed]";

/** Text with anything that looks like a key, a token or an account id taken out. */
export function redact(text: string): string {
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, REMOVED)
    .replace(/([?&](?:key|api_?key|access_token|token)=)[^&\s"']+/gi, `$1${REMOVED}`)
    .replace(/\bsk-[A-Za-z0-9_*-]{6,}/g, REMOVED)
    .replace(/\bAIza[0-9A-Za-z_-]{10,}/g, REMOVED)
    .replace(/\bvck_[A-Za-z0-9]{8,}/g, REMOVED)
    .replace(/\borg-[A-Za-z0-9]{6,}/g, REMOVED)
    .replace(/\bproj_[A-Za-z0-9]{6,}/g, REMOVED)
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, REMOVED);
}

const clip = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text);

/** A provider's message made fit to show a person: no keys, no links, no JSON. */
function plain(text: string, limit: number): string {
  const said = redact(text)
    // An SDK's wrapper ends in the JSON it could not read: stop where that starts.
    .replace(/[\s:]*(\[\s*)?\{\s*"[\s\S]*$/, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[{}]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
  return clip(said, limit);
}

const isPayment = (refusal: Refusal) => refusal === "credits" || refusal === "free-tier";

/** The refusals as clauses, the ones a person can act on first, in the order the routes were tried. */
function reasons(refused: Refused[]): string[] {
  const ordered = [...refused].sort((a, b) => Number(a.refusal === "access") - Number(b.refusal === "access"));
  return ordered.map(({ route, refusal, facts }, index) => {
    const known = REASONS[route][refusal];
    if (!known) {
      const said = plain(facts.message, 120).replace(/[.\s]+$/, "");
      const detail = [facts.status ? `HTTP ${facts.status}` : "", said].filter(Boolean).join(": ");
      return `${SERVICE[route]} refused the request${detail ? ` (${detail})` : ""}`;
    }
    // Said after another route's trouble, the gateway's line is short: the fix is already named.
    if (route === "gateway" && refusal === "credits" && index > 0) {
      return `Vercel AI Gateway needs paid credits${ordered.slice(0, index).some((r) => isPayment(r.refusal)) ? " too" : ""}`;
    }
    return known;
  });
}

const joined = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`);

/** What to tell the person when no route would draw: every route tried and why it said no. */
export function unavailableMessage(artistName: string, refused: Refused[]): string {
  if (!refused.length) return `${artistName} could not draw: no way to reach this artist is set up.`;
  return `${artistName} could not draw: ${joined(reasons(refused))}.`;
}

const NETWORK = /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|network/i;

/**
 * What to tell the person about any other failure, naming the service that
 * really failed. Routes that refused before it are still mentioned.
 */
export function failureMessage(artistName: string, route: ArtistRoute, error: unknown, earlier: Refused[] = []): string {
  const { status, message } = errorFacts(error);
  const service = SERVICE[route];
  let said: string;
  if (status === 429) said = `${service}'s rate limit was reached. Wait a minute and try again.`;
  else if (status >= 500 || status === 408) said = `${service} is having trouble right now (HTTP ${status}). Wait a minute and try again.`;
  else if (!status && NETWORK.test(message)) said = `Could not reach ${service}. Check the connection and try again.`;
  else {
    const words = plain(message, 220);
    said = `${artistName} could not draw this sheet${words ? `: ${words}` : ""}`;
    if (!/[.!?…]$/.test(said)) said += ".";
  }
  return earlier.length ? `${said} Also: ${joined(reasons(earlier))}.` : said;
}

/** One line for the server log about a failed route. Never the key, never the prompt. */
export function failureLog(artistId: string, route: ArtistRoute, error: unknown): string {
  const { status, type, code, message } = errorFacts(error);
  const tag = [type, code].filter(Boolean).map((part) => part.replace(/[^\w.-]/g, "")).join("/");
  const head = `${status ? `HTTP ${status}` : "no HTTP status"}${tag ? ` ${tag}` : ""}`;
  return `[draw] ${artistId} via ${route} failed: ${head}: ${clip(redact(message).replace(/\s+/g, " ").trim(), 200)}`;
}

/** A drawing that failed, already put in plain words, and knowing whether trying again can help. */
export class DrawError extends Error {
  name = "DrawError";
  status: number;
  retryable: boolean;
  constructor(message: string, facts: { status: number; retryable: boolean }) {
    super(message);
    this.status = facts.status;
    this.retryable = facts.retryable;
  }
}

/**
 * Worth one more try without the reference images: the model would not take
 * them, or its safety filter objected (photos of real people and stills of
 * other comics are the usual trigger, not the prompt).
 */
function isReferenceError(error: unknown): boolean {
  const e = error as { status?: number; statusCode?: number; message?: string };
  const status = Number(e?.statusCode ?? e?.status ?? 0);
  const message = String(e?.message ?? "");
  if (/safety system|moderation|content policy|safety_violations|rejected/i.test(message)) return true;
  return status === 400 && /image|edit|input|reference|mask|unsupported|not support/i.test(message);
}

export function isSafetyRefusal(error: unknown): boolean {
  return /safety system|moderation|content policy|safety_violations/i.test(String((error as Error)?.message ?? ""));
}

function referenceIntro(refs: Reference[]): string {
  if (!refs.length) return "";
  const list = refs.map((ref, i) => `${i + 1}. ${ref.label}`).join("\n");
  return `Reference images are attached, in this order:\n${list}\n\n`;
}

function fit(prompt: string, artist: Artist): string {
  if (!artist.maxPrompt || prompt.length <= artist.maxPrompt) return prompt;
  return `${prompt.slice(0, artist.maxPrompt - 1)}…`;
}

let openaiClient: ReturnType<typeof createOpenAI> | null = null;
function openai() {
  openaiClient ??= createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return openaiClient;
}

async function viaOpenAI(artist: Artist, prompt: string, refs: Reference[], signal: AbortSignal, aspect: Aspect) {
  const model = artist.id.split("/")[1];
  const result = await generateImage({
    model: openai().image(model),
    prompt: refs.length ? { text: prompt, images: refs.map((r) => r.data) } : prompt,
    size: SIZES[aspect],
    // Comics are full of fights, flames and monsters; "low" is OpenAI's
    // documented setting for less restrictive filtering of that.
    providerOptions: { openai: { moderation: "low" } },
    maxRetries: 0,
    abortSignal: signal,
  });
  return { data: Buffer.from(result.image.uint8Array), mime: result.image.mediaType || "image/png", usage: usageOf(result.usage) };
}

async function viaGemini(artist: Artist, prompt: string, refs: Reference[], deadline: number, aspect: Aspect) {
  const parts = refs.flatMap((ref) => [geminiText(`${ref.label}:`), geminiImagePart(ref.data)]);
  return geminiImage({ parts: [...parts, geminiText(prompt)], model: artist.id.split("/")[1], deadline, aspect: RATIOS[aspect] });
}

async function viaGateway(artist: Artist, prompt: string, refs: Reference[], signal: AbortSignal, aspect: Aspect) {
  if (artist.api === "text") {
    const result = await generateText({
      model: artist.id,
      messages: [
        {
          role: "user",
          content: [
            ...refs.map((ref) => ({ type: "file" as const, mediaType: "image/jpeg", data: ref.data })),
            { type: "text" as const, text: prompt },
          ],
        },
      ],
      providerOptions: { google: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: RATIOS[aspect] } } },
      maxRetries: 0,
      abortSignal: signal,
    });
    const file = result.files.find((f) => f.mediaType?.startsWith("image/"));
    if (!file) {
      const said = result.text?.trim();
      throw new Error(said ? `The model answered in words instead: ${said.slice(0, 200)}` : "The model returned no image.");
    }
    return { data: Buffer.from(file.uint8Array), mime: file.mediaType, usage: usageOf(result.usage) };
  }
  const result = await generateImage({
    model: artist.id,
    prompt: refs.length ? { text: prompt, images: refs.map((r) => r.data) } : prompt,
    ...(artist.sizing === "size" ? { size: SIZES[aspect] } : { aspectRatio: RATIOS[aspect] }),
    maxRetries: 0,
    abortSignal: signal,
  });
  return { data: Buffer.from(result.image.uint8Array), mime: result.image.mediaType || "image/png", usage: usageOf(result.usage) };
}

/** Draw one sheet. Throws the most useful error if no route could. */
export async function drawWith(
  artistId: string,
  options: { prompt: string; refs: Reference[]; deadline: number; aspect?: Aspect },
): Promise<Drawn> {
  const artist = getArtist(artistId);
  const routes = artistRoutes(artist, serverKeys());
  let refs = options.refs.slice(0, artist.refs);
  const aspect = options.aspect ?? "portrait";
  const refused: Refused[] = [];

  for (const route of routes) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const left = options.deadline - Date.now();
      if (left < 20_000) throw Object.assign(new Error("Ran out of time before drawing."), { name: "TimeoutError" });
      const prompt = fit(referenceIntro(refs) + options.prompt, artist);
      const signal = AbortSignal.timeout(left);
      try {
        const drawn =
          route === "openai"
            ? await viaOpenAI(artist, prompt, refs, signal, aspect)
            : route === "gemini"
              ? await viaGemini(artist, prompt, refs, options.deadline, aspect)
              : await viaGateway(artist, prompt, refs, signal, aspect);
        return { ...drawn, artist: artist.id, route };
      } catch (error) {
        console.error(failureLog(artist.id, route, error));
        if ((error as Error)?.name === "AbortError" || (error as Error)?.name === "TimeoutError") {
          throw Object.assign(new Error(`${artist.name} took too long.`), { name: "TimeoutError" });
        }
        // Refused for who is asking: nothing about this request will change that. On to the next route.
        const refusal = refusalOf(route, error);
        if (refusal) {
          refused.push({ route, refusal, facts: errorFacts(error) });
          break;
        }
        if (attempt === 0 && refs.length && isReferenceError(error)) {
          refs = [];
          continue;
        }
        const status = errorFacts(error).status;
        if (isSafetyRefusal(error)) {
          throw new DrawError(
            `${artist.name}'s safety filter refused this sheet, even without reference images. Redraw it with another artist.`,
            { status, retryable: false },
          );
        }
        throw new DrawError(failureMessage(artist.name, route, error, refused), { status, retryable: isTransient(error) });
      }
    }
  }
  // Nothing about this will change by waiting.
  throw Object.assign(new Error(unavailableMessage(artist.name, refused)), { name: "ArtistUnavailableError", retryable: false });
}
