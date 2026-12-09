// Shared between the server pipeline and the client studio.

import type { Era } from "./eras";

export type PageKind = "cover" | "page" | "back";
export type PageStatus = "pending" | "ready" | "failed";

/** One drawn sheet at the sizes the studio needs. */
export interface PageUrls {
  /** The image as drawn, for saving. */
  full: string;
  w1280: string;
  w640: string;
  w320: string;
}

export interface ComicPage {
  id: string;
  kind: PageKind;
  status: PageStatus;
  /** Bumped every time the page is redrawn; part of every file name. */
  rev?: number;
  urls?: PageUrls;
  caption?: string;
  error?: string;
  /** Failed attempts at drawing this sheet in the current run. */
  attempts?: number;
  /** The image model (artist) that drew the current image. */
  artist?: string;
  /** Draw it next time with this artist instead of the comic's own. */
  drawWith?: string;
  /**
   * The model asked for could not draw this sheet, so the other house's did:
   * which one failed, and why, said on the page so nobody is misled.
   */
  fallback?: { from: string; reason: string };
  /**
   * A change someone asked for, with marks on the page (fractions) pointing at it.
   * `fresh`: draw the page anew from its brief instead of revising the drawing.
   */
  edit?: { prompt: string; marks: [number, number][][]; fresh?: boolean };
  /** What drawing this sheet has cost, every drawing of it together, in US dollars (list-price estimate). */
  cost?: number;
}

export type SourceKind = "image" | "video" | "audio" | "document" | "text" | "link" | "file" | "import";

export interface ComicSource {
  kind: SourceKind;
  name: string;
  note?: string;
}

export interface ScriptLine {
  speaker: string;
  text: string;
}

export interface ScriptPanel {
  /** The camera in words, e.g. "Extreme wide shot, high angle". Older scripts have only this, free-worded. */
  shot: string;
  /** How much the frame takes in (see lib/shots.ts). */
  size?: "extreme wide" | "wide" | "medium" | "close" | "extreme close";
  /** Where the camera stands. */
  angle?: "eye level" | "low" | "high" | "overhead" | "over the shoulder" | "point of view";
  /** What the frame is for: establish the place, reveal, insert, reaction, the big moment… */
  purpose?: string;
  action: string;
  dialogue: ScriptLine[];
  caption?: string;
  sfx?: string;
  /** Seconds into the source video this panel is drawn from, when there is one. */
  timestamp?: number;
}

export interface ScriptPage {
  summary: string;
  panels: ScriptPanel[];
}

export interface ScriptCharacter {
  name: string;
  look: string;
  /** Seconds into the source video where this character is seen most clearly. */
  timestamp?: number;
}

export interface ComicScript {
  title: string;
  tagline: string;
  logline: string;
  setting: string;
  characters: ScriptCharacter[];
  cover: { concept: string; blurb: string };
  pages: ScriptPage[];
  back: { concept: string };
}

export interface ComicRef {
  /** Storage path, under the comic's private folder. */
  file: string;
  label: string;
  /**
   * likeness: who someone is. scene: what one moment looked like. placed: a photo the maker put on one sheet.
   * place: a real photograph of a real place the story names, found by research (see lib/places.ts).
   */
  role: "likeness" | "scene" | "placed" | "place";
  /** Older stills only: the story page (1-based, as numbered when made) a scene belongs to. */
  page?: number;
  /** The sheet this belongs to, by page id ("cover", "page-03", "back"). */
  sheet?: string;
  /** Place photos only: the place it shows, and where the photograph came from (its page, licence and author). */
  place?: string;
  source?: string;
  credit?: string;
}

export type ComicStatus = "generating" | "ready" | "failed";

/** The wide image a comic's share link shows, painted after its cover. */
export interface ShareImage {
  status: PageStatus;
  url?: string;
  rev?: number;
  artist?: string;
  attempts?: number;
  error?: string;
}
export type Quality = "standard" | "best";

/** The public record of a comic: everything the shelf and reader need. */
export interface Comic {
  id: string;
  title: string;
  issue?: number;
  tagline?: string;
  era: string;
  /** A style someone made (its id is in `era`), carried whole so the comic draws the same if the style changes. */
  style?: Era;
  collection: "new" | "classic";
  /** Classics keep the order they had on the old site. */
  order?: number;
  createdAt: string;
  status: ComicStatus;
  /** Human-readable line about what the pipeline is doing right now. */
  progress?: string;
  error?: string;
  prompt?: string;
  /** Older comics only: replaced by `artist`. */
  quality?: Quality;
  /** The image model sheets are drawn with unless a redraw picks another. */
  artist?: string;
  sources?: ComicSource[];
  pages: ComicPage[];
  /** Comics made before share images existed have none. */
  share?: ShareImage;
  script?: ComicScript;
  /** Set on listings: the comic has a saved script, so sheets can be drawn again. */
  canRedraw?: boolean;
  /** The highest story page id ever used, so a removed page's id is never reused. */
  pageSeq?: number;
  /** Its maker locked it: everyone can read it, only the maker changes it, and anyone else changes a copy. */
  locked?: boolean;
  /** The comic this one was copied from, when it began as a copy. */
  copyOf?: string;
  /** Made in one go with its twin, from the same material, one by each model: both carry the same pair id. */
  pair?: string;
  /** A mix: pages picked from a pair of twins, put together as a comic of its own. */
  mixOf?: [string, string];
}

/** What the maker said about one sheet when laying the book out. */
export interface PagePlan {
  /** The front cover, the back cover, or a story page by number (1-based). */
  slot: "cover" | "back" | number;
  /** What happens on it, in the maker's words. */
  note?: string;
  /** The photos that belong on it: indexes into the request's `uploads`. */
  photos: number[];
}

/** A file the studio received, as the client hands it to /api/generate. */
export interface UploadRef {
  /** Blob URL on Vercel, `uploads/<id>` locally. */
  ref: string;
  name: string;
  mime: string;
  size: number;
}

export interface GenerateRequest {
  prompt: string;
  /** A title the maker typed; used exactly as written. */
  title?: string;
  era: string;
  /** Filled in by the server for a style someone made; never taken from a request body. */
  style?: Era;
  /** 0 means "let the story decide". */
  pages: number;
  /** Image model id, see lib/artists.ts. */
  artist: string;
  uploads: UploadRef[];
  links: string[];
  /** The layout, when the maker made one: which photos and what story go on which sheet. */
  plan?: PagePlan[];
  /** Made together with another comic from the same material, one by each model (see ./pair.ts). */
  pair?: string;
}

export interface StudioInfo {
  hasKey: boolean;
  hasFfmpeg: boolean;
  /** Where uploads go: straight to Vercel Blob, or to this server. */
  storage: "blob" | "local";
  /** Removing comics needs the studio passcode (making and redrawing do not). */
  locked: boolean;
  /** Which of the artists' own-key routes this server has. */
  keys: { openai: boolean; gemini: boolean };
}
