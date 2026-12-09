// What the breakdown pages and the techniques feed show: each entry is one
// feature or technique with a run that makes our own example. Examples are
// made once, kept, and never made again, so the pages cost nothing to visit.
// This file has no secrets: the browser reads it too.

import type { LabAspect, LabModel, LabTool } from "./models";

export interface Credit {
  name: string;
  handle?: string;
  url: string;
}

export interface Showcase {
  id: string;
  /** Where it appears. */
  page: "nano" | "openai" | "feed";
  title: string;
  /** One line: why it matters. */
  line: string;
  model: LabModel;
  tool: LabTool;
  prompt?: string;
  aspect?: LabAspect;
  scene?: string;
  palette?: string[];
  font?: string;
  search?: boolean;
  /** Works on the result of another entry's example. */
  from?: string;
  /** A painted area for mark and markup examples: a circle (cx, cy, r as fractions). */
  circle?: [number, number, number];
  /** No live example; the card links straight to the playground. */
  noExample?: boolean;
  /** Show another entry's example instead of making a new one. */
  sameExampleAs?: string;
  credit?: Credit;
  /** For the feed: when it was added (ISO). */
  added?: string;
}

/** The glass-collection template, in our own words, after Ege's series prompt. One slot: the object. */
export const GLASS_TEMPLATE =
  "Ultra-minimal studio product photograph of [OBJECT], recreated entirely in perfectly clear, colourless optical glass: every part and detail of the real object faithfully kept, polished smooth edges, physically accurate refraction. Straight-on, perfectly centred, the object filling 70 percent of the frame, floating with a very soft shadow just below it. 85mm lens, f/11, edge-to-edge sharp, soft diffused frontal light with a faint rim light, fixed 5500K. Flat uniform #E5E5E5 background, no gradient, no vignette. No logos, text, tint, frosted glass, props, stands or CGI look.";

export const SHOWCASE: Showcase[] = [
  // ---- Nano Banana 3 ------------------------------------------------------
  {
    id: "nano-create",
    page: "nano",
    title: "Prestige-level images",
    line: "Light, texture and faces that hold up at full size.",
    model: "nano",
    tool: "create",
    prompt: "A lone detective in a long coat on a rain-soaked rooftop at night, city lights blurred below, one red neon sign reflected in a puddle, cinematic chiaroscuro",
    aspect: "4:3",
  },
  {
    id: "nano-mark",
    page: "nano",
    title: "Mask edits keep every other pixel",
    line: "Paint an area, say what goes there. Nothing outside it moves, at full resolution.",
    model: "nano",
    tool: "mark",
    from: "nano-create",
    circle: [0.5, 0.42, 0.16],
    prompt: "a glowing paper lantern floating in the air",
  },
  {
    id: "nano-scene",
    page: "nano",
    title: "Same scene, any weather",
    line: "Light, rain and seasons change; people and places stay put.",
    model: "nano",
    tool: "scene",
    scene: "snow",
    from: "nano-create",
  },
  {
    id: "nano-cutout",
    page: "nano",
    title: "Real transparency",
    line: "Cut out any object, or make new ones on a transparent background.",
    model: "nano",
    tool: "cutout",
    prompt: "the detective",
    from: "nano-create",
  },
  {
    id: "nano-layers",
    page: "nano",
    title: "Layer decomposition",
    line: "One flat picture comes apart into movable layers, with the hidden background filled in.",
    model: "nano",
    tool: "layers",
    from: "nano-create",
  },
  {
    id: "nano-depth",
    page: "nano",
    title: "Depth and surface normals",
    line: "Pixel-aligned 3D maps from any photo. Enough to relight it or make it move.",
    model: "nano",
    tool: "depth",
    from: "nano-create",
  },
  {
    id: "nano-vector",
    page: "nano",
    title: "Layered SVG with live text",
    line: "Logos and posters as real vectors you can open and edit.",
    model: "nano",
    tool: "vector",
    prompt: "A bold poster for a night jazz festival called BLUE HOUR, a saxophone silhouette made of crescent moons",
    aspect: "3:4",
  },
  {
    id: "nano-palette",
    page: "nano",
    title: "Exact colours and type",
    line: "Give hex codes and a typeface; it keeps to them.",
    model: "nano",
    tool: "create",
    prompt: "A minimalist travel poster for Kyoto that says KYOTO in large letters, a single pagoda and a setting sun",
    palette: ["#0F1B2D", "#F2E8D5", "#D6321A"],
    font: "condensed",
    aspect: "3:4",
  },
  {
    id: "nano-translate",
    page: "nano",
    title: "Translate a design",
    line: "Every word in another language; the design doesn't change.",
    model: "nano",
    tool: "translate",
    prompt: "Japanese",
    from: "nano-palette",
  },
  {
    id: "nano-wide",
    page: "nano",
    title: "Extreme shapes: 4:1 to 1:8",
    line: "Banners, scrolls and panoramas without stretching.",
    model: "nano",
    tool: "create",
    prompt: "A sweeping panorama of a misty mountain range at dawn, a tiny red train crossing a stone viaduct",
    aspect: "4:1",
  },
  {
    id: "nano-search",
    page: "nano",
    title: "Live facts from Google",
    line: "It can look things up first, so real places and current facts come out right.",
    model: "nano",
    tool: "create",
    prompt: "An elegant infographic of the five tallest buildings in the world today, drawn to scale, with their names and heights",
    search: true,
    aspect: "16:9",
  },
  {
    id: "nano-upscale",
    page: "nano",
    title: "Upscale to 4K",
    line: "Bigger and sharper with nothing reinterpreted.",
    model: "nano",
    tool: "upscale",
    from: "nano-create",
  },
  {
    id: "nano-video",
    page: "nano",
    title: "From video to picture",
    line: "Hand it a clip; it understands the motion and makes the shot you describe.",
    model: "nano",
    tool: "video",
    noExample: true,
  },
  {
    id: "nano-refs",
    page: "nano",
    title: "Up to 14 references",
    line: "Characters, products and styles stay the same across a whole series.",
    model: "nano",
    tool: "create",
    noExample: true,
  },

  // ---- GPT Image 2.6 ------------------------------------------------------
  {
    id: "oa-sunburst",
    page: "openai",
    title: "Sunburst: the most detail",
    line: "OpenAI's best. Dense scenes, small text and hands come out right.",
    model: "sunburst",
    tool: "create",
    prompt: "A crowded night market in Taipei seen from above, hundreds of tiny lanterns, hand-painted signs, steam rising from food stalls",
    aspect: "3:2",
  },
  {
    id: "oa-flare",
    page: "openai",
    title: "Flare: drafts in seconds",
    line: "Half the time of before. Good for trying ideas fast.",
    model: "flare",
    tool: "create",
    prompt: "A tiny astronaut tending a bonsai tree on a floating asteroid, soft morning light",
    aspect: "1:1",
  },
  {
    id: "oa-markup",
    page: "openai",
    title: "Markup: draw where to change",
    line: "Scribble over the spot. Only that spot changes.",
    model: "sunburst",
    tool: "mark",
    from: "oa-flare",
    circle: [0.5, 0.3, 0.14],
    prompt: "a small glowing moon",
  },
  {
    id: "oa-transparent",
    page: "openai",
    title: "Transparent backgrounds",
    line: "Stickers, product shots and game art, ready to drop in.",
    model: "sunburst",
    tool: "cutout",
    from: "oa-flare",
  },
  {
    id: "oa-svg",
    page: "openai",
    title: "SVG output",
    line: "Vector files straight from a prompt.",
    model: "sunburst",
    tool: "vector",
    prompt: "A friendly flat logo of a fox curled into a circle, two colours",
    aspect: "1:1",
  },
  {
    id: "oa-gif",
    page: "openai",
    title: "Animated GIFs",
    line: "A looping animation from one prompt, in one call.",
    model: "flare",
    tool: "animate",
    prompt: "A paper boat bobbing on gentle waves under falling rain",
    aspect: "1:1",
  },
  {
    id: "oa-inputs",
    page: "openai",
    title: "Up to 16 input images",
    line: "Combine products, people and places in one picture.",
    model: "sunburst",
    tool: "edit",
    noExample: true,
  },

  // ---- Techniques feed ----------------------------------------------------
  {
    id: "tech-alive",
    page: "feed",
    title: "Make a photo come alive",
    line: "Nano Banana 3 reads depth and surfaces from one image. Tilt it, relight it, and grow moss, ivy or spray paint that follows the walls.",
    model: "nano",
    tool: "depth",
    from: "nano-create",
    credit: { name: "Yixiang", handle: "@yixiang6688", url: "https://x.com/yixiang6688/status/2130511453253959731" },
    added: "2026-12-09T18:00:00Z",
  },
  {
    id: "tech-glass",
    page: "feed",
    title: "See-through glass",
    line: "Nano Banana 3 makes glass you can actually see through, then reads the same picture for its surfaces, depth and the light it throws. Put it over any backdrop: the backdrop bends and splits into colour behind it, and the caustics move with your finger.",
    model: "nano",
    tool: "glass",
    aspect: "4:3",
    credit: { name: "Ben Cobley", handle: "@cobley_ben", url: "https://x.com/cobley_ben/status/2130463790177321379" },
    added: "2026-12-09T18:48:00Z",
  },
  {
    id: "tech-mesh",
    page: "feed",
    title: "Turn one photo into a 3D object",
    line: "Nano Banana 3 guesses how far away every pixel is and which way each surface faces. We push those points out into a real mesh you can spin with a finger and save as a 3D file. No scanner needed.",
    model: "nano",
    tool: "depth",
    from: "nano-create",
    noExample: true,
    sameExampleAs: "tech-alive",
    credit: { name: "ImagineArt", handle: "@ImagineArt_X", url: "https://x.com/ImagineArt_X/status/2130684796959391889" },
    added: "2026-12-09T18:25:00Z",
  },
  {
    id: "tech-paint3d",
    page: "feed",
    title: "Paint a 3D model",
    line: "Render a clay model from four sides, let Nano Banana 3 paint all four at once, then wrap the paint back onto the model.",
    model: "nano",
    tool: "paint3d",
    noExample: true,
    credit: { name: "JungleSilicon", handle: "@junglesilicon", url: "https://x.com/junglesilicon/status/2130513074264387584" },
    added: "2026-12-09T18:00:00Z",
  },
  {
    id: "tech-glass",
    page: "feed",
    title: "A glass collection",
    line: "One locked studio prompt with a slot for the object: every result looks like it belongs to the same series.",
    model: "nano",
    tool: "create",
    prompt: GLASS_TEMPLATE.replace("[OBJECT]", "a classic handheld game console"),
    aspect: "1:1",
    credit: { name: "Ege", handle: "@egeberkina", url: "https://x.com/egeberkina/status/2130610035050901701" },
    added: "2026-12-09T18:00:00Z",
  },
  {
    id: "tech-stayput",
    page: "feed",
    title: "Edit again and again",
    line: "Change one thing at a time; the rest stays put with no loss of sharpness.",
    model: "nano",
    tool: "scene",
    scene: "neon",
    from: "nano-create",
    credit: { name: "Ege", handle: "@egeberkina", url: "https://x.com/egeberkina/status/2130407077747302564" },
    added: "2026-12-09T18:00:00Z",
  },
  {
    id: "tech-fal",
    page: "feed",
    title: "The full toolkit",
    line: "SVG layers, transparency, segmenting, depth, upsampling and video to image, all from one model.",
    model: "nano",
    tool: "layers",
    from: "nano-create",
    noExample: true,
    credit: { name: "fal", handle: "@fal", url: "https://x.com/fal/status/2130367462692512030" },
    added: "2026-12-09T18:00:00Z",
  },
];

export const showcaseFor = (page: Showcase["page"]) => SHOWCASE.filter((s) => s.page === page);

/** A playground link that opens with this entry's tool, model and words ready. */
export function tryLink(s: Pick<Showcase, "tool" | "model" | "prompt" | "aspect" | "scene">, src?: string): string {
  const q = new URLSearchParams({ tool: s.tool, model: s.model });
  if (s.prompt && s.prompt.length < 1500) q.set("p", s.prompt);
  if (s.aspect) q.set("ar", s.aspect);
  if (s.scene) q.set("scene", s.scene);
  if (src) q.set("src", src);
  return `/playground?${q.toString()}`;
}
