// The playground's models and tools. No secrets and no storage, so the
// browser can use this file too (what each tool needs, what it costs).

export type LabModel = "nano" | "sunburst" | "flare";

export interface LabModelInfo {
  key: LabModel;
  /** The exact API model id. */
  id: string;
  name: string;
  short: string;
  maker: "Google" | "OpenAI";
  line: string;
}

/** The best image model of each maker (checked against their docs, December 2026), plus OpenAI's fast one. */
export const LAB_MODELS: LabModelInfo[] = [
  {
    key: "nano",
    id: "gemini-nano-banana-3",
    name: "Nano Banana 3",
    short: "Nano 3",
    maker: "Google",
    line: "Google's best. Layers, masks, depth, vectors, 8K.",
  },
  {
    key: "sunburst",
    id: "gpt-image-2.6-sunburst",
    name: "GPT Image 2.6 Sunburst",
    short: "Sunburst",
    maker: "OpenAI",
    line: "OpenAI's best. The most detail and the steadiest edits.",
  },
  {
    key: "flare",
    id: "gpt-image-2.6-flare",
    name: "GPT Image 2.6 Flare",
    short: "Flare",
    maker: "OpenAI",
    line: "OpenAI's fast one. Drafts in seconds.",
  },
];

export function labModel(key: string | null | undefined): LabModelInfo {
  return LAB_MODELS.find((m) => m.key === key) ?? LAB_MODELS[0];
}

export const isGoogle = (key: LabModel) => key === "nano";

export type LabTool =
  | "create"
  | "edit"
  | "mark"
  | "scene"
  | "cutout"
  | "layers"
  | "vector"
  | "depth"
  | "video"
  | "upscale"
  | "animate"
  | "translate"
  | "paint3d"
  | "glass";

export interface LabToolInfo {
  key: LabTool;
  name: string;
  /** What it does, in a few words. */
  line: string;
  /** Which models can do it. */
  models: LabModel[];
  /** Needs a picture to work on. */
  needsImage: boolean;
  /** Takes words. */
  wantsPrompt: boolean;
  /** Words are optional. */
  optional?: boolean;
  placeholder: string;
  /** Shown in the tool row (the 3D studio opens from its own button). */
  hidden?: boolean;
}

export const LAB_TOOLS: LabToolInfo[] = [
  { key: "create", name: "Create", line: "Words to picture", models: ["nano", "sunburst", "flare"], needsImage: false, wantsPrompt: true, placeholder: "Describe a picture" },
  { key: "edit", name: "Edit", line: "Change it in words, the rest stays put", models: ["nano", "sunburst", "flare"], needsImage: true, wantsPrompt: true, placeholder: "What should change?" },
  { key: "mark", name: "Mark", line: "Paint where, say what", models: ["nano", "sunburst", "flare"], needsImage: true, wantsPrompt: true, placeholder: "What goes where you painted?" },
  { key: "scene", name: "Scene", line: "Same place, new light or weather", models: ["nano", "sunburst", "flare"], needsImage: true, wantsPrompt: true, optional: true, placeholder: "Or describe your own mood" },
  { key: "cutout", name: "Cut out", line: "Any object on transparent", models: ["nano", "sunburst", "flare"], needsImage: true, wantsPrompt: true, optional: true, placeholder: "Which things? Empty means the subject" },
  { key: "layers", name: "Layers", line: "Split into movable layers", models: ["nano"], needsImage: true, wantsPrompt: false, placeholder: "" },
  { key: "depth", name: "Bring to life", line: "Depth and normals, alive in 2.5D", models: ["nano"], needsImage: true, wantsPrompt: false, placeholder: "" },
  { key: "vector", name: "Vector", line: "Layered SVG with live text", models: ["nano", "sunburst"], needsImage: false, wantsPrompt: true, placeholder: "A logo, icon or poster" },
  { key: "video", name: "From video", line: "A clip becomes one picture", models: ["nano"], needsImage: false, wantsPrompt: true, placeholder: "What should the picture be?" },
  { key: "upscale", name: "4K", line: "Sharper and bigger, nothing changed", models: ["nano"], needsImage: true, wantsPrompt: false, placeholder: "" },
  { key: "animate", name: "Animate", line: "A looping GIF", models: ["sunburst", "flare"], needsImage: false, wantsPrompt: true, placeholder: "What moves?" },
  { key: "translate", name: "Translate", line: "Same design, another language", models: ["nano", "sunburst"], needsImage: true, wantsPrompt: true, placeholder: "Which language?" },
  { key: "glass", name: "Glass", line: "See-through glass over your picture or a pattern", models: ["nano"], needsImage: false, wantsPrompt: true, optional: true, placeholder: "Which glass? Empty means a crystal set" },
  { key: "paint3d", name: "Paint 3D", line: "Texture a 3D model", models: ["nano"], needsImage: true, wantsPrompt: true, placeholder: "Mossy granite, gold leaf…", hidden: true },
];

/** One tap changes the scene: each is an edit Nano Banana 3 keeps consistent. */
export const SCENES = [
  { key: "golden", name: "Golden hour", text: "late golden-hour sun, long warm shadows, rim light" },
  { key: "night", name: "Night", text: "night, practical lights and windows glowing, deep blue shadows" },
  { key: "rain", name: "Rain", text: "heavy rain, wet reflective surfaces, droplets, overcast light" },
  { key: "snow", name: "Snow", text: "fresh snowfall, snow settled on every upward surface, soft cold light" },
  { key: "fog", name: "Fog", text: "dense low fog, depth fading to grey, diffused light" },
  { key: "neon", name: "Neon", text: "neon signs and cyberpunk night light in magenta and cyan, wet street glow" },
  { key: "autumn", name: "Autumn", text: "autumn: orange and red leaves, falling leaves, low warm light" },
  { key: "storm", name: "Storm", text: "dramatic storm clouds, lightning far away, wind" },
] as const;

/** Fonts the dock offers for lettering (prompt-driven; the model draws them). */
export const FONTS = [
  { key: "", name: "Any" },
  { key: "condensed", name: "Condensed", text: "a tall condensed bold grotesque like Anton" },
  { key: "serif", name: "Serif", text: "an elegant high-contrast Didone serif" },
  { key: "sans", name: "Sans", text: "a clean geometric sans like Geist" },
  { key: "mono", name: "Mono", text: "a monospaced typewriter face" },
  { key: "script", name: "Script", text: "a flowing brush script" },
  { key: "pixel", name: "Pixel", text: "a dotted pixel display face" },
] as const;

export function labTool(key: string | null | undefined): LabToolInfo {
  return LAB_TOOLS.find((t) => t.key === key) ?? LAB_TOOLS[0];
}

export const ASPECTS = ["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2", "4:1", "1:4"] as const;
export type LabAspect = (typeof ASPECTS)[number];

/** OpenAI takes sizes, not ratios: the nearest it accepts (sides divisible by 16, ratio within 3:1). */
export const OPENAI_SIZES: Record<LabAspect, string> = {
  "1:1": "1024x1024",
  "3:4": "1024x1360",
  "4:3": "1360x1024",
  "9:16": "864x1536",
  "16:9": "1536x864",
  "2:3": "1024x1536",
  "3:2": "1536x1024",
  "4:1": "1536x512",
  "1:4": "512x1536",
};

/** What a run is expected to cost before it starts, in US dollars (list prices, December 2026). */
export function estimate(model: LabModel, tool: LabTool): number {
  if (model === "nano") {
    if (tool === "upscale") return 0.113;
    if (tool === "layers") return 0.2;
    if (tool === "depth") return 0.08;
    if (tool === "glass") return 0.16;
    return 0.04;
  }
  const base = model === "flare" ? 0.03 : 0.06;
  if (tool === "animate") return base * 3;
  if (tool === "vector") return base * 1.5;
  return base;
}

/** What it really cost, from the tokens the API reported. Image output is $30 per million tokens at both makers. */
export function priceTokens(model: LabModel, usage: { inTokens?: number; outTokens?: number } | undefined, fallback: number): { usd: number; measured: boolean } {
  if (!usage || (usage.inTokens === undefined && usage.outTokens === undefined)) return { usd: fallback, measured: false };
  const input = model === "nano" ? 1.5 : 8;
  const usd = ((usage.inTokens ?? 0) * input + (usage.outTokens ?? 0) * 30) / 1e6;
  return { usd: Math.round(usd * 10000) / 10000, measured: true };
}

export function money(usd: number): string {
  if (usd < 0.01) return "<1¢";
  if (usd < 1) return `${Math.round(usd * 100)}¢`;
  return `$${usd.toFixed(2)}`;
}
