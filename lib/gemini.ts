// Thin wrapper over the Gemini Interactions API: one call shape for "read
// these things and answer in JSON" and one for "draw this".
//
// Everything model-specific lives here, so pointing the studio at another
// image model means replacing `generateImage` and nothing else.

import { GoogleGenAI } from "@google/genai";

export type Part =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mime_type: string }
  | { type: "video"; uri: string; mime_type?: string }
  | { type: "audio"; uri: string; mime_type: string }
  | { type: "document"; data?: string; uri?: string; mime_type: string };

export const text = (value: string): Part => ({ type: "text", text: value });
export const image = (data: Buffer, mime = "image/jpeg"): Part => ({
  type: "image",
  data: data.toString("base64"),
  mime_type: mime,
});

export function apiKey(): string {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
}

export const MODELS = {
  /**
   * Read the sources (video included) and write the script. Tried in order:
   * each model has its own rate limits, so one being busy does not stop a comic.
   */
  text: (process.env.GEMINI_TEXT_MODEL || "gemini-4-hydrogen,gemini-3.6-flash,gemini-3.5-flash-lite")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean),
  imageSize: process.env.COMIC_IMAGE_SIZE || "2K",
};

let client: GoogleGenAI | null = null;
function gemini(): GoogleGenAI {
  const key = apiKey();
  if (!key) throw new Error("GEMINI_API_KEY is not set. Add it to .env.local and restart.");
  client ??= new GoogleGenAI({ apiKey: key });
  return client;
}

function statusOf(error: unknown): number {
  const e = error as { status?: number; statusCode?: number; code?: number };
  return Number(e?.status ?? e?.statusCode ?? e?.code ?? 0);
}

/**
 * A 429 that waiting will not fix: the key's plan has no allowance at all for
 * this model ("limit: 0"). Google's free tier does this for image models.
 */
export function isBillingError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return statusOf(error) === 429 && /limit:\s*0\b/i.test(message);
}

export const BILLING_MESSAGE =
  "This Gemini key is on the free tier, which cannot draw images (Google sets that limit to 0). Turn on billing for the key in Google AI Studio, then use Draw missing sheets.";

function modelIn(message: string): string | null {
  return message.match(/for model\s+([\w.-]+)/i)?.[1] ?? null;
}

export function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const status = statusOf(error);
  if (isBillingError(error)) {
    const model = modelIn(message);
    if (!model || /image|banana/i.test(model)) return BILLING_MESSAGE;
    return `This Gemini key's plan has no allowance for ${model}. Turn on billing for the key in Google AI Studio, or set GEMINI_TEXT_MODEL to a model it can use.`;
  }
  if (status === 401 || status === 403 || /api key/i.test(message)) {
    return "Gemini rejected the API key. Check GEMINI_API_KEY.";
  }
  if (status === 429) {
    const model = modelIn(message);
    return `Gemini's rate limit${model ? ` for ${model}` : ""} was reached${/free tier/i.test(message) ? " (free tier)" : ""}. Wait a minute and try again.`;
  }
  if (status === 503) return "Gemini is overloaded right now. Wait a minute and try again.";
  if (status === 404) return `Gemini does not know that model. ${message}`;
  return message.length > 300 ? `${message.slice(0, 300)}…` : message;
}

/** Worth trying again later: rate limits, server hiccups, timeouts. */
export function isTransient(error: unknown): boolean {
  // An error that already knows (see DrawError in ./draw.ts) is believed.
  const known = (error as { retryable?: unknown })?.retryable;
  if (typeof known === "boolean") return known;
  if (isBillingError(error)) return false;
  const status = statusOf(error);
  const name = (error as Error)?.name;
  const message = (error as Error)?.message ?? "";
  // "fetch failed" and socket resets are the network, not the request.
  const network = /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|network/i.test(message);
  return status === 429 || status >= 500 || network || name === "RetryableError" || name === "TimeoutError";
}

class TimeoutError extends Error {
  name = "TimeoutError";
}

function withTimeout<T>(label: string, work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${label} took longer than ${Math.round(ms / 1000)}s.`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Run `call`, retrying transient failures while there is time left before
 * `deadline` (a server function only lives so long).
 */
async function withRetry<T>(label: string, deadline: number, call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const left = deadline - Date.now();
    if (left < 15_000) throw new TimeoutError(`${label} ran out of time.`);
    try {
      return await withTimeout(label, call(), left);
    } catch (error) {
      // Rate limits are per minute: retrying a second later only burns another request.
      const wait = (statusOf(error) === 429 ? [20_000, 40_000] : [2000, 6000])[attempt];
      if (!isTransient(error) || wait === undefined || deadline - Date.now() < wait + 30_000) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/**
 * The stable API takes a turn as a `user_input` step; a bare list of mixed
 * parts (labels between images, text after a video) is only accepted on v1beta.
 */
function asInput(parts: Part[]) {
  return [{ type: "user_input" as const, content: parts }];
}

/** Told what each call took, for counting what a comic cost (see ./costs.ts). */
export type Meter = (model: string, usage: { inTokens?: number; outTokens?: number } | undefined) => void;

/** The tokens an interaction took, thinking counted as output (it is billed as output). */
export function interactionUsage(interaction: { usage?: { total_input_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number } }) {
  const u = interaction.usage;
  if (!u) return undefined;
  return { inTokens: u.total_input_tokens, outTokens: (u.total_output_tokens ?? 0) + (u.total_thought_tokens ?? 0) };
}

function note(meter: Meter | undefined, model: string, interaction: Parameters<typeof interactionUsage>[0]) {
  try {
    meter?.(model, interactionUsage(interaction));
  } catch {
    // Counting never holds anything up.
  }
}

class RetryableError extends Error {
  name = "RetryableError";
}

export async function generateJson<T>(options: {
  parts: Part[];
  system: string;
  schema: Record<string, unknown>;
  deadline: number;
  meter?: Meter;
}): Promise<T> {
  let lastError: unknown;
  for (const [index, model] of MODELS.text.entries()) {
    const last = index === MODELS.text.length - 1;
    try {
      // Rate limits are per model, so on a 429 go straight to the next model
      // instead of waiting out this one (unless it is the last).
      const call = async () => {
        const interaction = await gemini().interactions.create({
          model,
          input: asInput(options.parts),
          system_instruction: options.system,
          response_format: { type: "text", mime_type: "application/json", schema: options.schema },
          // Sources can be personal photos and videos; do not keep them server-side.
          store: false,
        });
        note(options.meter, model, interaction);
        const raw = interaction.output_text;
        if (!raw) {
          throw new Error(`The script model returned nothing (status: ${interaction.status ?? "unknown"}).`);
        }
        try {
          return JSON.parse(raw) as T;
        } catch {
          throw new RetryableError("The script came back as malformed JSON.");
        }
      };
      return last ? await withRetry("Writing the script", options.deadline, call) : await withTimeout("Writing the script", call(), Math.max(options.deadline - Date.now(), 1000));
    } catch (error) {
      lastError = error;
      const status = statusOf(error);
      const tryNext = status === 429 || status === 404 || status === 503 || isBillingError(error);
      if (last || !tryNext || options.deadline - Date.now() < 45_000) throw error;
    }
  }
  throw lastError;
}

/** The JSON object in a model's answer: bare, in a code fence, or with words around it. Null when there is none. */
export function looseJson(raw: string | null | undefined): Record<string, unknown> | null {
  const text = (raw ?? "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * One short question answered in JSON, for helpers that must never hold a
 * comic up (see ./research.ts): the lightest model first, no automatic
 * retries, and a hard limit on the whole call. With `search`, the model may
 * look things up with Google Search first; the shape of the answer is then
 * asked for in words (`system` must describe it), since not every model takes
 * a response schema together with a tool.
 */
export async function askJson(options: {
  prompt: string;
  system: string;
  schema: Record<string, unknown>;
  timeoutMs: number;
  search?: boolean;
  meter?: Meter;
  /** The models to try, in order (default: lightest first). */
  models?: string[];
}): Promise<Record<string, unknown>> {
  const until = Date.now() + options.timeoutMs;
  let lastError: unknown = new TimeoutError("No time to ask.");
  for (const model of options.models?.length ? options.models : [...MODELS.text].reverse()) {
    const left = until - Date.now();
    if (left < 1500) break;
    try {
      const interaction = await withTimeout(
        "Asking",
        gemini().interactions.create(
          {
            model,
            input: asInput([text(options.prompt)]),
            system_instruction: options.system,
            ...(options.search
              ? { tools: [{ type: "google_search" as const }] }
              : { response_format: { type: "text" as const, mime_type: "application/json", schema: options.schema } }),
            store: false,
          },
          // The SDK would otherwise wait out rate limits by itself, for half a minute.
          { maxRetries: 0, timeout: left, signal: AbortSignal.timeout(left) },
        ),
        left,
      );
      note(options.meter, model, interaction);
      const answer = looseJson(interaction.output_text);
      if (answer) return answer;
      lastError = new Error(`The model did not answer in JSON (status: ${interaction.status ?? "unknown"}).`);
    } catch (error) {
      // Each model has its own allowance: one refusing does not mean the next will.
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * One look at a picture, answered in JSON: the strongest model first, no
 * automatic retries, a hard limit on the whole call. For checks that must
 * never hold a comic up for long (see ./inspect.ts).
 */
export async function lookJson(options: {
  prompt: string;
  system: string;
  schema: Record<string, unknown>;
  picture: Buffer;
  mime?: string;
  timeoutMs: number;
  meter?: Meter;
}): Promise<Record<string, unknown>> {
  const until = Date.now() + options.timeoutMs;
  let lastError: unknown = new TimeoutError("No time to look.");
  for (const model of MODELS.text) {
    const left = until - Date.now();
    if (left < 2000) break;
    try {
      const interaction = await withTimeout(
        "Looking",
        gemini().interactions.create(
          {
            model,
            input: asInput([text(options.prompt), image(options.picture, options.mime ?? "image/jpeg")]),
            system_instruction: options.system,
            response_format: { type: "text" as const, mime_type: "application/json", schema: options.schema },
            store: false,
          },
          { maxRetries: 0, timeout: left, signal: AbortSignal.timeout(left) },
        ),
        left,
      );
      note(options.meter, model, interaction);
      const answer = looseJson(interaction.output_text);
      if (answer) return answer;
      lastError = new Error(`The model did not answer in JSON (status: ${interaction.status ?? "unknown"}).`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** One attempt at drawing with a Gemini image model, using this server's Gemini key. */
export async function generateImage(options: {
  parts: Part[];
  model: string;
  deadline: number;
  aspect?: string;
}): Promise<{ data: Buffer; mime: string; usage?: { inTokens?: number; outTokens?: number } }> {
  const left = options.deadline - Date.now();
  if (left < 20_000) throw new TimeoutError("Ran out of time before drawing.");
  return withTimeout(
    "Drawing",
    (async () => {
      const interaction = await gemini().interactions.create({
        model: options.model,
        input: asInput(options.parts),
        response_format: {
          type: "image",
          aspect_ratio: options.aspect ?? "2:3",
          image_size: MODELS.imageSize,
        },
        store: false,
      });
      const out = interaction.output_image;
      if (!out?.data) {
        // The model answered in words instead of a picture: usually a refusal.
        const said = interaction.output_text?.trim();
        throw new Error(
          said
            ? `The image model declined: ${said.slice(0, 220)}`
            : `The image model returned no image (status: ${interaction.status ?? "unknown"}).`,
        );
      }
      return { data: Buffer.from(out.data, "base64"), mime: out.mime_type || "image/png", usage: interactionUsage(interaction) };
    })(),
    left,
  );
}

export interface RemoteFile {
  name: string;
  uri: string;
  mime: string;
  state: "PROCESSING" | "ACTIVE" | "FAILED";
}

function remote(file: { name?: string; uri?: string; mimeType?: string; state?: string }, mime: string): RemoteFile {
  const state = file.state === "ACTIVE" || file.state === "FAILED" ? file.state : "PROCESSING";
  return { name: file.name ?? "", uri: file.uri ?? "", mime: file.mimeType || mime, state };
}

/** Hand a large file (video, audio, document) to Gemini. It is usable once `checkFile` says ACTIVE. */
export async function uploadFile(filePath: string, mime: string): Promise<RemoteFile> {
  const uploaded = await gemini().files.upload({ file: filePath, config: { mimeType: mime } });
  if (!uploaded.name) throw new Error("Gemini did not accept the upload.");
  return remote(uploaded, mime);
}

export async function checkFile(name: string, mime: string): Promise<RemoteFile> {
  return remote(await gemini().files.get({ name }), mime);
}

export async function deleteFile(name: string): Promise<void> {
  try {
    await gemini().files.delete({ name });
  } catch {
    // Uploaded files expire on their own after two days; nothing to do.
  }
}

/**
 * One question about pictures, answered in JSON, for helpers that must never
 * hold the editor up (see ./letters.ts): the lightest model first, no
 * automatic retries, and a hard limit on the whole call.
 */
export async function seeJson(options: { parts: Part[]; system: string; schema: Record<string, unknown>; timeoutMs: number; meter?: Meter }): Promise<Record<string, unknown>> {
  const until = Date.now() + options.timeoutMs;
  let lastError: unknown = new TimeoutError("No time to look.");
  for (const model of [...MODELS.text].reverse()) {
    const left = until - Date.now();
    if (left < 3000) break;
    try {
      const interaction = await withTimeout(
        "Looking",
        gemini().interactions.create(
          {
            model,
            input: asInput(options.parts),
            system_instruction: options.system,
            response_format: { type: "text" as const, mime_type: "application/json", schema: options.schema },
            // The page may show someone's own photos: do not keep it server-side.
            store: false,
          },
          { maxRetries: 0, timeout: left, signal: AbortSignal.timeout(left) },
        ),
        left,
      );
      note(options.meter, model, interaction);
      const answer = looseJson(interaction.output_text);
      if (answer) return answer;
      lastError = new Error(`The model did not answer in JSON (status: ${interaction.status ?? "unknown"}).`);
    } catch (error) {
      // Each model has its own allowance: one refusing does not mean the next will.
      lastError = error;
    }
  }
  throw lastError;
}
