// One playground run: takes what the browser sent, calls the right model with
// the right request for the tool, stores what comes back and says what it cost.

import sharp from "sharp";
import { clip, img, nano, words, type Out, type Part } from "./google";
import { estimate, FONTS, labModel, labTool, OPENAI_SIZES, priceTokens, SCENES, type LabAspect, type LabModel, type LabTool } from "./models";
import { gptImage } from "./openai";
import { readLab, saveOutput } from "./store";

export interface RunInput {
  model: LabModel;
  tool: LabTool;
  prompt?: string;
  aspect?: LabAspect;
  /** The picture to work on: a playground URL or a data URL. */
  src?: string;
  /** Strokes painted over src: a transparent PNG as a data URL. */
  mark?: string;
  /** More pictures to use as references (data or playground URLs). */
  refs?: string[];
  /** A short clip (data URL) or frames taken from one, for "From video". */
  video?: string;
  frames?: string[];
  palette?: string[];
  font?: string;
  scene?: string;
  /** Sharper and slower: 2K on Nano Banana 3, high quality at OpenAI. */
  hd?: boolean;
  /** Let Nano Banana 3 look things up on Google first (live facts, real places). */
  search?: boolean;
  /** Nano Banana 3's last turn, so an edit continues it. */
  previous?: string;
}

export interface RunOutput {
  url: string;
  mime: string;
  kind: "image" | "svg" | "gif" | "layer" | "depth" | "normal" | "glass" | "caustic" | "backdrop";
  label?: string;
}

export interface RunResult {
  outputs: RunOutput[];
  usd: number;
  measured: boolean;
  ms: number;
  /** Pass back as `previous` to keep editing this picture with Nano Banana 3. */
  turn?: string;
  note?: string;
}

export class InputError extends Error {}

const MAX_BYTES = 12 * 1024 * 1024;

async function picture(ref: string | undefined): Promise<Out | null> {
  if (!ref) return null;
  const m = ref.match(/^data:([a-z/+.-]+);base64,(.+)$/i);
  if (m) {
    const data = Buffer.from(m[2], "base64");
    if (data.length > MAX_BYTES) throw new InputError("That picture is too big. Try a smaller one.");
    return { data, mime: m[1] };
  }
  const data = await readLab(ref);
  if (!data) throw new InputError("Couldn't find that picture any more. Upload it again.");
  const ext = ref.split(".").pop()?.toLowerCase();
  return { data, mime: ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg" };
}

/** Upright, at most `max` on the long side, as PNG (keeps transparency) or JPEG. */
async function normalize(p: Out, max = 2048, min = 0): Promise<{ data: Buffer; mime: string; width: number; height: number }> {
  let s = sharp(p.data, { failOn: "none" }).rotate();
  const meta = await s.metadata();
  let w = meta.width ?? 1024;
  let h = meta.height ?? 1024;
  const long = Math.max(w, h);
  const scale = long > max ? max / long : min && long < min ? min / long : 1;
  if (scale !== 1) {
    w = Math.round(w * scale);
    h = Math.round(h * scale);
    s = s.resize(w, h, { fit: "fill" });
  }
  const alpha = !!meta.hasAlpha;
  const data = alpha ? await s.png().toBuffer() : await s.jpeg({ quality: 92 }).toBuffer();
  return { data, mime: alpha ? "image/png" : "image/jpeg", width: w, height: h };
}

/** The painted strokes, resized to the picture. */
async function strokes(mark: Out, width: number, height: number): Promise<Buffer> {
  return sharp(mark.data).resize(width, height, { fit: "fill" }).ensureAlpha().png().toBuffer();
}

/** A black-and-white mask for Nano Banana 3: white where painted, grown a little so edges blend. */
async function binaryMask(stroke: Buffer, width: number, height: number): Promise<Buffer> {
  const grow = Math.max(2, Math.round(Math.max(width, height) / 300));
  return sharp(stroke).resize(width, height, { fit: "fill" }).extractChannel(3).blur(grow).threshold(8).toColourspace("b-w").png().toBuffer();
}

/** The strokes drawn in red over the picture, so a model can see what was marked. */
async function markedUp(base: Buffer, stroke: Buffer): Promise<Buffer> {
  const red = await sharp(stroke)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .then(({ data, info }) => {
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0) {
          data[i] = 255;
          data[i + 1] = 30;
          data[i + 2] = 30;
          data[i + 3] = Math.max(data[i + 3], 170);
        }
      }
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    });
  return sharp(base).composite([{ input: red }]).jpeg({ quality: 92 }).toBuffer();
}

const NANO_RATIOS: Record<string, number> = { "1:1": 1, "3:4": 3 / 4, "4:3": 4 / 3, "9:16": 9 / 16, "16:9": 16 / 9, "2:3": 2 / 3, "3:2": 3 / 2, "4:5": 4 / 5, "5:4": 5 / 4, "21:9": 21 / 9, "4:1": 4, "1:4": 1 / 4 };

/** The ratio Nano Banana 3 takes that is closest to a picture's shape. */
export function nearestRatio(width: number, height: number): string {
  const r = width / height;
  let best = "1:1";
  let gap = Infinity;
  for (const [k, v] of Object.entries(NANO_RATIOS)) {
    const g = Math.abs(Math.log(v / r));
    if (g < gap) {
      gap = g;
      best = k;
    }
  }
  return best;
}

/** The OpenAI size closest to a picture's shape. */
function openaiSize(width: number, height: number): string {
  const r = width / height;
  let best = OPENAI_SIZES["1:1"];
  let gap = Infinity;
  for (const size of Object.values(OPENAI_SIZES)) {
    const [w, h] = size.split("x").map(Number);
    const g = Math.abs(Math.log(w / h / r));
    if (g < gap) {
      gap = g;
      best = size;
    }
  }
  return best;
}

/** Colour and lettering wishes, written so both models follow them. */
export function styleLine(palette?: string[], font?: string): string {
  const parts: string[] = [];
  const hexes = (palette ?? []).filter((h) => /^#[0-9a-f]{6}$/i.test(h)).slice(0, 6);
  if (hexes.length) parts.push(`Use exactly this colour palette and no other dominant colours: ${hexes.join(", ")}.`);
  const f = FONTS.find((x) => x.key === font && x.key);
  if (f && "text" in f) parts.push(`Set any lettering in ${f.text}.`);
  return parts.join(" ");
}

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 4000);

/** What each tool asks the model, in words. */
export function promptFor(tool: LabTool, input: RunInput): string {
  const said = clean(input.prompt);
  const style = styleLine(input.palette, input.font);
  const join = (...xs: string[]) => xs.filter(Boolean).join(" ");
  switch (tool) {
    case "create":
      return join(said, style);
    case "edit":
      return join(said, "Change only what this asks; keep everything else exactly as it is, at full detail.", style);
    case "mark":
      return join(`In the marked area only: ${said || "remove what is there and fill it naturally"}.`, "Leave everything outside the marked area untouched.", style);
    case "scene": {
      const preset = SCENES.find((s) => s.key === input.scene);
      const mood = said || preset?.text || "golden-hour light";
      return join(`Show this exact scene with ${mood}.`, "Keep the composition, every object, every person and their poses the same; change only the light, weather, season and atmosphere, and let them touch every surface believably.", style);
    }
    case "cutout":
      return input.mark
        ? "Cut out the objects marked in red onto a fully transparent background. Remove the red marks. Keep clean edges and fine detail like hair."
        : `Cut out ${said || "the main subject"} onto a fully transparent background. Keep clean edges and fine detail like hair; nothing else stays.`;
    case "layers":
      return "Decompose this image into separate layers with transparent backgrounds: first the clean background with the foreground removed and filled in, then each main element on its own layer, front-most last. Return every layer as its own image.";
    case "vector":
      return join(said, "Clean flat vector artwork with tidy shapes and live, editable text.", style);
    case "video":
      return join(said || "The single best still from this clip, as a finished photograph.", style);
    case "translate":
      return `Translate every piece of text in this image into ${said || "Spanish"}. Keep the design, fonts, colours, layout and everything else identical.`;
    case "animate":
      return join(said, "A smooth seamless loop.", style);
    case "paint3d":
      return join(
        `This is a 2x2 grid showing the same untextured grey clay 3D model from four angles. Paint the model as: ${said || "weathered stone"}.`,
        "Paint it consistently across all four views as one object. Keep every silhouette, contour, the camera angles and the 2x2 layout exactly; keep the plain flat mid-grey background; no new objects, no text.",
        style,
      );
    case "glass":
      return join(
        `${said || "A small still life of clear crystal objects: a faceted tumbler, a glass ring, a triangular prism and a clear sphere"}, made of clear optical glass, centred with space around it.`,
        "Real partial transparency: the background is fully transparent, and the glass itself is see-through, mostly 10 to 40 percent opaque, so whatever is placed behind it shows through. Keep bright highlights and dark refracting edges opaque, and let thicker glass be a little more opaque. Soft studio light, no table, no floor, no shadow, no backdrop, no text.",
        style,
      );
    default:
      return said;
  }
}

const DEPTH_PROMPT =
  "Output a monocular depth map of this exact image, pixel-aligned with it: a smooth grayscale image where the nearest surfaces are white and the farthest are black. No texture, no edges drawn, no text, nothing else.";
const NORMAL_PROMPT =
  "Output camera-space surface normals of this exact image as an RGB normal map, pixel-aligned with it: red is x to the right, green is y up, blue is z toward the camera, so a surface facing the camera is (128,128,255). No texture, no text, nothing else.";

const CAUSTIC_PROMPT =
  "This is clear glass on a grey background. Output only the light it would throw onto a flat white table below it, lit by one hard light from the upper left: bright caustic patterns, focused glints and thin rainbow edges where light passes through the glass, falling just below and to the lower right of each object, on pure black. Draw no objects, no shadows, no table, no text; everything else is black.";

/** A see-through picture laid on flat grey, so the map prompts see the glass clearly. */
async function onGrey(p: Out): Promise<Buffer> {
  return sharp(p.data).flatten({ background: "#808080" }).jpeg({ quality: 92 }).toBuffer();
}

export async function runLab(input: RunInput, signal?: AbortSignal): Promise<RunResult> {
  const started = Date.now();
  const model = labModel(input.model);
  const tool = labTool(input.tool);
  if (!tool.models.includes(model.key)) throw new InputError(`${tool.name} works with ${tool.models.map((m) => labModel(m).short).join(" or ")}.`);
  const said = clean(input.prompt);
  if (tool.wantsPrompt && !tool.optional && !said && tool.key !== "mark" && tool.key !== "video") throw new InputError("Add a few words first.");

  const srcRaw = await picture(input.src);
  if (tool.needsImage && !srcRaw) throw new InputError("Add a picture first.");
  const markRaw = await picture(input.mark);
  const refsRaw = (await Promise.all((input.refs ?? []).slice(0, model.key === "nano" ? 13 : 15).map((r) => picture(r)))).filter(Boolean) as Out[];
  if (tool.key === "mark" && !markRaw) throw new InputError("Paint over the part to change first.");

  const outputs: RunOutput[] = [];
  let usage: { inTokens?: number; outTokens?: number } | undefined;
  const add = (u?: { inTokens?: number; outTokens?: number }) => {
    if (!u) return;
    usage = { inTokens: (usage?.inTokens ?? 0) + (u.inTokens ?? 0), outTokens: (usage?.outTokens ?? 0) + (u.outTokens ?? 0) };
  };
  const keep = async (o: Out, kind: RunOutput["kind"], label?: string) => {
    outputs.push({ url: await saveOutput(o.data, o.mime), mime: o.mime, kind, label });
  };
  const prompt = promptFor(tool.key, input);
  let turn: string | undefined;
  let note: string | undefined;

  if (model.key === "nano") {
    // Masks need a base between 512 px and 2K; everything else is fine up to 2K too.
    const base = srcRaw ? await normalize(srcRaw, 2048, tool.key === "mark" ? 512 : 0) : null;
    const ratio = base ? nearestRatio(base.width, base.height) : input.aspect || "1:1";
    const refs = await Promise.all(refsRaw.map(async (r) => normalize(r, 1536)));
    const refParts: Part[] = refs.map((r) => img(r.data, r.mime));
    const size = input.hd ? "2K" : "1K";
    // Continue the last turn when editing what Nano Banana 3 just made: it keeps the picture steadier.
    const chain = (tool.key === "edit" || tool.key === "translate" || tool.key === "scene") && input.previous && /^[\w-]{6,200}$/.test(input.previous) ? input.previous : undefined;

    const call = async (parts: Part[], extra: Partial<Parameters<typeof nano>[0]> = {}) => {
      const r = await nano({ parts, aspect: ratio, size, thinking: input.hd ? "high" : undefined, signal, ...extra });
      add(r.usage);
      return r;
    };

    switch (tool.key) {
      case "create":
      case "vector": {
        const r = await call([...refParts, words(prompt)], {
          store: tool.key === "create",
          search: !!input.search,
          ...(tool.key === "vector" ? { task: "svg_layering" as const, size: "2K" as const, thinking: undefined } : {}),
        });
        turn = r.id;
        if (r.svg) outputs.push({ url: await saveOutput(Buffer.from(r.svg), "image/svg+xml"), mime: "image/svg+xml", kind: "svg", label: "SVG" });
        for (const o of r.images) await keep(o, "image", r.svg ? "Preview" : undefined);
        break;
      }
      case "edit":
      case "translate":
      case "scene": {
        let r;
        try {
          r = chain ? await call([...refParts, words(prompt)], { store: true, previous: chain }) : null;
        } catch {
          r = null; // An expired turn: start fresh from the picture itself.
        }
        r ??= await call([img(base!.data, base!.mime), ...refParts, words(prompt)], { store: true });
        turn = r.id;
        for (const o of r.images) await keep(o, "image");
        break;
      }
      case "mark": {
        const stroke = await strokes(markRaw!, base!.width, base!.height);
        const mask = await binaryMask(stroke, base!.width, base!.height);
        const r = await call([img(base!.data, base!.mime, "base_image"), img(mask, "image/png", "mask"), ...refParts, words(prompt)], { store: true });
        turn = r.id;
        for (const o of r.images) await keep(o, "image");
        break;
      }
      case "cutout": {
        const input0 = markRaw ? await markedUp(base!.data, await strokes(markRaw, base!.width, base!.height)) : base!.data;
        const r = await call([img(input0, markRaw ? "image/jpeg" : base!.mime), words(prompt)], { background: "transparent", mime: "image/png" });
        for (const o of r.images) await keep(o, "image", "Cut out");
        break;
      }
      case "layers": {
        const r = await call([img(base!.data, base!.mime), words(prompt)], { background: "auto", mime: "image/png" });
        let i = 0;
        for (const o of r.images) await keep(o, "layer", i++ === 0 ? "Background" : `Layer ${i}`);
        break;
      }
      case "depth": {
        const [d, n] = await Promise.all([
          call([img(base!.data, base!.mime), words(DEPTH_PROMPT)], { mime: "image/png" }),
          call([img(base!.data, base!.mime), words(NORMAL_PROMPT)], { mime: "image/png" }),
        ]);
        await keep({ data: base!.data, mime: base!.mime }, "image", "Picture");
        await keep(d.images[0], "depth", "Depth");
        await keep(n.images[0], "normal", "Normals");
        break;
      }
      case "video": {
        const parts: Part[] = [];
        const v = await picture(input.video);
        if (v && v.mime.startsWith("video/")) parts.push(clip(v.data, v.mime));
        else {
          const frames = (await Promise.all((input.frames ?? []).slice(0, 10).map((f) => picture(f)))).filter(Boolean) as Out[];
          if (!frames.length) throw new InputError("Add a video first.");
          for (const f of frames) parts.push(img(f.data, f.mime));
          note = "Long clip, so I sent its key frames.";
        }
        const r = await call([...parts, ...refParts, words(prompt)], { store: true });
        turn = r.id;
        for (const o of r.images) await keep(o, "image");
        break;
      }
      case "upscale": {
        const r = await call([img(base!.data, base!.mime)], { task: "upscale", size: "4K", thinking: undefined });
        for (const o of r.images) await keep(o, "image", "4K");
        break;
      }
      case "glass": {
        // 1. The glass on a transparent background, see-through in its body.
        const g = await call([...refParts, words(prompt)], { background: "transparent", mime: "image/png", aspect: base ? ratio : input.aspect || "4:3" });
        const glass = g.images[0];
        if (!glass) throw new Error("No glass came back. Try again.");
        // 2. Its surface directions, depth and the light it throws, all read from that same picture.
        const grey = await onGrey(glass);
        const gm = await sharp(glass.data).metadata();
        const same = nearestRatio(gm.width ?? 1024, gm.height ?? 1024);
        const [n, d, c] = await Promise.all([
          call([img(grey, "image/jpeg"), words(NORMAL_PROMPT)], { mime: "image/png", aspect: same }),
          call([img(grey, "image/jpeg"), words(DEPTH_PROMPT)], { mime: "image/png", aspect: same }),
          call([img(grey, "image/jpeg"), words(CAUSTIC_PROMPT)], { mime: "image/png", aspect: same }),
        ]);
        await keep(glass, "glass", "Glass");
        if (n.images[0]) await keep(n.images[0], "normal", "Normals");
        if (d.images[0]) await keep(d.images[0], "depth", "Depth");
        if (c.images[0]) await keep(c.images[0], "caustic", "Caustics");
        if (base) await keep({ data: base.data, mime: base.mime }, "backdrop", "Behind the glass");
        break;
      }
      case "paint3d": {
        const r = await call([img(base!.data, base!.mime), ...refParts, words(prompt)], { aspect: "1:1" });
        for (const o of r.images) await keep(o, "image", "Painted views");
        break;
      }
      default:
        throw new InputError(`${tool.name} isn't ready for Nano Banana 3.`);
    }
  } else {
    const quality = input.hd ? "high" : model.key === "flare" ? "low" : "medium";
    const base = srcRaw ? await normalize(srcRaw, 2048) : null;
    const size = base ? openaiSize(base.width, base.height) : OPENAI_SIZES[input.aspect ?? "1:1"] ?? OPENAI_SIZES["1:1"];
    const refs = await Promise.all(refsRaw.map((r) => normalize(r, 1536)));
    const images = [...(base ? [{ data: base.data, mime: base.mime }] : []), ...refs.map((r) => ({ data: r.data, mime: r.mime }))];
    const go = async (extra: Partial<Parameters<typeof gptImage>[0]>) => {
      const r = await gptImage({ model: model.id, prompt, size, quality, images: images.length ? images : undefined, signal, ...extra });
      add(r.usage);
      return r;
    };
    switch (tool.key) {
      case "create":
      case "edit":
      case "scene":
      case "translate": {
        const r = await go({});
        for (const o of r.images) await keep(o, "image");
        break;
      }
      case "mark": {
        const stroke = await strokes(markRaw!, base!.width, base!.height);
        const r = await go({ markup: stroke });
        for (const o of r.images) await keep(o, "image");
        break;
      }
      case "cutout": {
        if (markRaw) images[0] = { data: await markedUp(base!.data, await strokes(markRaw, base!.width, base!.height)), mime: "image/jpeg" };
        const r = await go({ background: "transparent", format: "png" });
        for (const o of r.images) await keep(o, "image", "Cut out");
        break;
      }
      case "vector": {
        const r = await go({ format: "svg" });
        for (const o of r.images) await keep(o, o.mime.includes("svg") ? "svg" : "image", "SVG");
        break;
      }
      case "animate": {
        // 9 frames tile a 3x3 sheet; keeping each frame within 1024px keeps the sheet under OpenAI's 3840px limit.
        const [w, h] = size.split("x").map(Number);
        const k = Math.min(1, 1024 / Math.max(w, h));
        const r16 = (n: number) => Math.max(256, Math.round((n * k) / 16) * 16);
        const r = await go({ format: "gif", frames: 9, size: `${r16(w)}x${r16(h)}` });
        for (const o of r.images) await keep(o, "gif", "Loop");
        break;
      }
      default:
        throw new InputError(`${tool.name} works with Nano Banana 3.`);
    }
  }

  const priced = priceTokens(model.key, usage, estimate(model.key, tool.key));
  return { outputs, usd: priced.usd, measured: priced.measured, ms: Date.now() - started, turn, note };
}
