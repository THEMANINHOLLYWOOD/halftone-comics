// Styles people make: a look anyone can describe in a sentence, written out
// by the model as fully as the studio's own styles, and shared with everyone.
// The rules for what a stored style may hold live here, away from storage.

import { ERAS, getEra, type Era } from "./eras";

export interface UserStyle extends Era {
  /** Who made it, as they call themselves (may be empty). */
  by: string;
  createdAt: string;
  /** How many comics have been made in it. */
  uses: number;
}

export const USER_STYLE_ID = /^u:[a-z0-9-]{3,48}$/;
export const isUserStyleId = (id: unknown): id is string => typeof id === "string" && USER_STYLE_ID.test(id);
const HEX = /^#[0-9a-f]{6}$/i;

const clip = (value: unknown, limit: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "");

/** A stored or model-written style, checked field by field; null when it lacks what drawing needs. */
export function cleanStyle(raw: unknown, id: string, by = "", now = new Date().toISOString()): UserStyle | null {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = clip(body.name, 40);
  const art = clip(body.art, 900);
  if (!name || !art || !isUserStyleId(id)) return null;
  const inks = Array.isArray(body.swatch) ? body.swatch.filter((c): c is string => typeof c === "string" && HEX.test(c)) : [];
  const base = getEra("prestige");
  return {
    id,
    name,
    years: clip(body.years, 24) || "new",
    blurb: clip(body.blurb, 140) || art.slice(0, 120),
    swatch: [inks[0] ?? "#141414", inks[1] ?? "#d6321a", inks[2] ?? "#f2e3b3"],
    art,
    print: clip(body.print, 500) || base.print,
    lettering: clip(body.lettering, 400) || base.lettering,
    cover: clip(body.cover, 600) || base.cover,
    back: clip(body.back, 400) || base.back,
    by: clip(body.by, 40) || clip(by, 40),
    createdAt: typeof body.createdAt === "string" ? body.createdAt : now,
    uses: Math.max(0, Math.round(Number(body.uses) || 0)),
  };
}

/** An id for a new style: its name in lower case, and a few random letters so names can repeat. */
export function styleIdFor(name: string, random = Math.random): string {
  const slug =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "style";
  return `u:${slug}-${random().toString(36).slice(2, 7).padEnd(5, "0")}`;
}

/** What the studio's styles and people's styles look like to the model, for writing one. */
export const STYLE_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", description: "1 to 3 words." },
    years: { type: "string", description: "A tiny tag under the name: a period, a place or a medium, up to 3 words." },
    blurb: { type: "string", description: "One short sentence on how it looks." },
    swatch: { type: "array", items: { type: "string" }, description: "Three hex colours that sum it up, like #f2d21b." },
    art: { type: "string", description: "Line art, colour and rendering, in detail, for an artist." },
    print: { type: "string", description: "The paper and printing it looks printed on." },
    lettering: { type: "string", description: "Balloons, captions and sound effects." },
    cover: { type: "string", description: "Front-cover furniture: masthead, issue box, price, barcode. Never a real publisher." },
    back: { type: "string", description: "What its back cover is like." },
  },
  required: ["name", "years", "blurb", "swatch", "art", "print", "lettering", "cover", "back"],
};

export function styleSystem(): string {
  const example = ERAS.find((e) => e.id === "newsstand") ?? ERAS[0];
  return [
    "You write comic art styles for a comic-making studio. Someone describes a look in a few words; you write it out as fully as the studio's own styles, so an image model can draw whole comics in it.",
    "Be specific and visual: line weight, inking, colour palette and how it is applied, texture, light, panel feel, printing. Bold and distinctive beats safe.",
    "Never name a living artist, a real publisher, a brand, a franchise or a trademarked character. Describe the look itself instead.",
    "Keep it suitable for everyone.",
    `An example of the depth wanted (the studio's ${example.name} style):`,
    JSON.stringify({ name: example.name, years: example.years, blurb: example.blurb, swatch: example.swatch, art: example.art, print: example.print, lettering: example.lettering, cover: example.cover, back: example.back }),
  ].join("\n");
}

/** The style a comic or request is drawn in: its own (a person's style) or one of the studio's. */
export function styleOf(target: { era?: string; style?: Era }): Era {
  return target.style ?? getEra(target.era);
}
