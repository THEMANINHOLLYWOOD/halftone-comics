// Nano Banana 3 through the Gemini Interactions API (v1beta, where the new
// tasks live: layers, masks, transparency, SVG layering, upscaling).
// Request shapes follow Google's image generation docs, December 2026.

import { GoogleGenAI } from "@google/genai";
import { apiKey } from "../gemini";

export const NANO = "gemini-nano-banana-3";

export interface Out {
  data: Buffer;
  mime: string;
}

export interface GoogleResult {
  images: Out[];
  /** An SVG the model wrote (SVG layering), when there is one. */
  svg?: string;
  /** Kept by Google so the next edit can continue this one (multi-turn). */
  id?: string;
  text?: string;
  usage?: { inTokens?: number; outTokens?: number };
}

let client: GoogleGenAI | null = null;
function beta(): GoogleGenAI {
  const key = apiKey();
  if (!key) throw new Error("This server has no Gemini key.");
  client ??= new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: "v1beta", timeout: 290_000 } });
  return client;
}

type Item = { type?: string; data?: string; mime_type?: string; text?: string };
type Step = { type?: string; content?: Item[] };
type Interaction = {
  id?: string;
  steps?: Step[];
  output_text?: string;
  status?: string;
  usage?: { total_input_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number };
};

/** Every picture the model gave back, in order (layer decomposition returns several). */
export function imagesOf(interaction: Interaction): Out[] {
  const steps = interaction.steps ?? [];
  let start = 0;
  steps.forEach((s, i) => {
    if (s.type === "user_input") start = i + 1;
  });
  const out: Out[] = [];
  for (const step of steps.slice(start)) {
    if (step.type !== "model_output") continue;
    for (const item of step.content ?? []) {
      if ((item.type === "image" || item.type === "document") && item.data) out.push({ data: Buffer.from(item.data, "base64"), mime: item.mime_type || "image/png" });
    }
  }
  return out;
}

export type ImagePart = { type: "image"; data: string; mime_type: string; annotations?: unknown[] };
export type TextPart = { type: "text"; text: string };
export type VideoPart = { type: "video"; data: string; mime_type: string };
export type Part = ImagePart | TextPart | VideoPart;

export const img = (data: Buffer, mime: string, role?: "base_image" | "mask"): ImagePart => ({
  type: "image",
  data: data.toString("base64"),
  mime_type: mime,
  ...(role ? { annotations: [{ type: "image_metadata", reference_type: role }] } : {}),
});
export const words = (text: string): TextPart => ({ type: "text", text });
export const clip = (data: Buffer, mime: string): VideoPart => ({ type: "video", data: data.toString("base64"), mime_type: mime });

export interface NanoCall {
  parts: Part[];
  aspect?: string;
  size?: "1K" | "2K" | "4K" | "8K";
  mime?: "image/png" | "image/jpeg";
  background?: "transparent" | "opaque" | "auto";
  task?: "svg_layering" | "upscale";
  thinking?: "minimal" | "medium" | "high";
  search?: boolean;
  /** Keep the conversation at Google so a later edit can continue it. */
  store?: boolean;
  /** Continue an earlier stored turn (consistent multi-turn editing). */
  previous?: string;
  signal?: AbortSignal;
}

export async function nano(call: NanoCall): Promise<GoogleResult> {
  const format: Record<string, unknown> = { type: "image", image_size: call.size ?? "1K" };
  if (call.aspect && call.task !== "upscale") format.aspect_ratio = call.aspect;
  if (call.mime) format.mime_type = call.mime;
  if (call.background && call.background !== "auto") format.background = call.background;
  const generation: Record<string, unknown> = {};
  if (call.task) generation.image_config = { task: call.task };
  if (call.thinking && call.task !== "upscale") generation.thinking_level = call.thinking;

  const body: Record<string, unknown> = {
    model: NANO,
    input: call.parts,
    response_modalities: ["text", "image"],
    response_format: format,
    store: !!call.store,
  };
  if (call.previous) body.previous_interaction_id = call.previous;
  if (Object.keys(generation).length) body.generation_config = generation;
  if (call.search) body.tools = [{ type: "google_search" }];

  const interaction = (await beta().interactions.create(body as never, {
    maxRetries: 0,
    ...(call.signal ? { signal: call.signal } : {}),
  })) as unknown as Interaction;

  const all = imagesOf(interaction);
  let svg: string | undefined;
  const images: Out[] = [];
  for (const o of all) {
    if (o.mime.includes("svg")) svg ??= o.data.toString("utf8");
    else images.push(o);
  }
  if (!svg) {
    const m = interaction.output_text?.match(/<svg[\s\S]*<\/svg>/i);
    if (m) svg = m[0];
  }
  const u = interaction.usage;
  const usage = u ? { inTokens: u.total_input_tokens, outTokens: (u.total_output_tokens ?? 0) + (u.total_thought_tokens ?? 0) } : undefined;
  if (!images.length && !svg) {
    const said = interaction.output_text?.trim();
    throw new Error(said ? `Nano Banana 3 answered in words: ${said.slice(0, 200)}` : `Nano Banana 3 returned no image (${interaction.status ?? "no status"}).`);
  }
  return { images, svg, id: call.store ? interaction.id : undefined, text: interaction.output_text, usage };
}
