// GPT Image 2.6 (Sunburst and Flare) through OpenAI's Image API, called
// directly so the new fields (markup, complexity, SVG and GIF output) go
// through as documented, December 2026.

import type { Out } from "./google";

export interface OpenAIResult {
  images: Out[];
  usage?: { inTokens?: number; outTokens?: number };
}

export interface OpenAICall {
  model: string;
  prompt: string;
  /** Pictures to work on; the first is the one markup is drawn over. */
  images?: { data: Buffer; mime: string }[];
  /** A transparent PNG the same size as the first image: where to change. */
  markup?: Buffer;
  size?: string;
  quality?: "low" | "medium" | "high" | "auto";
  complexity?: "low" | "medium" | "high";
  background?: "transparent" | "opaque" | "auto";
  format?: "png" | "jpeg" | "webp" | "gif" | "svg";
  frames?: number;
  signal?: AbortSignal;
}

const MIME: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" };

const dataUrl = (data: Buffer, mime: string) => `data:${mime};base64,${data.toString("base64")}`;

export class OpenAIError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function gptImage(call: OpenAICall): Promise<OpenAIResult> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("This server has no OpenAI key.");
  const editing = !!call.images?.length;
  const format = call.format ?? "png";
  const body: Record<string, unknown> = {
    model: call.model,
    prompt: call.prompt.slice(0, 32000),
    n: 1,
    // Comics and art are full of fights, fire and monsters; "low" is OpenAI's setting for less strict filtering of that.
    moderation: "low",
    output_format: format,
  };
  if (call.size) body.size = call.size;
  if (call.quality) body.quality = call.quality;
  if (call.complexity) body.complexity = call.complexity;
  if (call.background && call.background !== "auto") body.background = call.background;
  if (format === "gif") body.frame_count = Math.max(2, Math.min(16, call.frames ?? 9));
  // SVG output is written by a separate author model, which the API asks us to name.
  if (format === "svg") body.svg = { model: process.env.OPENAI_SVG_MODEL || "gpt-6.1-sol", reasoning: { effort: "low" } };
  if (editing) body.images = call.images!.slice(0, 16).map((i) => ({ image_url: dataUrl(i.data, i.mime) }));
  if (call.markup) body.markup = { image_url: dataUrl(call.markup, "image/png") };

  const res = await fetch(`https://api.openai.com/v1/images/${editing ? "edits" : "generations"}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: call.signal ?? AbortSignal.timeout(280_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { b64_json?: string }[];
    output_format?: string;
    usage?: { input_tokens?: number; output_tokens?: number };
    error?: { message?: string };
  };
  if (!res.ok) throw new OpenAIError(json.error?.message || `OpenAI said ${res.status}.`, res.status);
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) throw new OpenAIError("OpenAI returned no image.", 502);
  const fmt = json.output_format ?? format;
  return {
    images: [{ data: Buffer.from(b64, "base64"), mime: MIME[fmt] ?? "image/png" }],
    usage: json.usage ? { inTokens: json.usage.input_tokens, outTokens: json.usage.output_tokens } : undefined,
  };
}
