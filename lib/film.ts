// A comic's own share film: its cover, then its pages, each drifting slowly
// and dissolving into the next, and the last dissolving back into the cover so
// it plays on a loop with no visible join. The rules are here, with no storage
// and no ffmpeg in them (see ./film-make.ts for the making).

import type { Comic } from "./types";

export const FILM = {
  /** Portrait, the shape of a page: the sheet fills the frame. */
  width: 720,
  height: 1080,
  fps: 30,
  /** Seconds each sheet has to itself, and seconds it shares with the next while they dissolve. */
  hold: 2.5,
  fade: 0.5,
  /** Sheets in a film, at most: it stays short, and small enough to send. */
  most: 6,
  /** How far a sheet drifts closer (or back) while it is on screen. */
  drift: 0.07,
} as const;

export interface FilmSheet {
  id: string;
  /** Where the sheet's picture is in storage. */
  file: string;
}

const FILES = "/api/files/";

/** Up to `count` of `list`, spread from its first to its last, in order. */
function spread<T>(list: T[], count: number): T[] {
  if (list.length <= count) return list;
  if (count <= 1) return list.slice(0, Math.max(count, 0));
  return Array.from({ length: count }, (_, i) => list[Math.round((i * (list.length - 1)) / (count - 1))]);
}

/**
 * The sheets a comic's film shows: its cover, then its story pages (sampled
 * from first to last when there are many). Only sheets that are drawn, and
 * only this comic's own files. Fewer than two leaves nothing to film.
 */
export function filmSheets(comic: Comic): FilmSheet[] {
  const home = `${FILES}comics/${comic.id}/`;
  const drawn = comic.pages.flatMap((page) => {
    const url = page.status === "ready" ? page.urls?.w1280 : undefined;
    return url?.startsWith(home) ? [{ kind: page.kind, id: page.id, file: url.slice(FILES.length) }] : [];
  });
  const cover = drawn.filter((s) => s.kind === "cover").slice(0, 1);
  const story = spread(
    drawn.filter((s) => s.kind === "page"),
    FILM.most - cover.length,
  );
  const sheets = [...cover, ...story].map(({ id, file }) => ({ id, file }));
  return sheets.length >= 2 ? sheets : [];
}

/** A short name for exactly these sheets, filmed this way: redraw one and the name changes. */
export function filmKey(sheets: FilmSheet[]): string {
  const text = [FILM.width, FILM.height, FILM.fps, FILM.hold, FILM.fade, FILM.drift, ...sheets.map((s) => s.file)].join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(7, "0");
}

/**
 * How long a film may be kept, and by whom: the browser, for a day. Never the
 * CDN in front of the site: it answers a request for part of a film with the
 * whole film, and players that ask for parts (Safari, link previews) then
 * refuse to play it. The site answers parts itself (see `byteRange`). It has
 * to say "private": the CDN keeps anything marked "public", with or without
 * `s-maxage`.
 */
export const FILM_CACHE = "private, max-age=86400";

export function filmPath(id: string, key: string): string {
  return `comics/${id}/film.${key}.mp4`;
}

/** Where a comic's film plays from, or null when it has nothing to film yet. */
export function filmUrl(comic: Comic): string | null {
  const sheets = filmSheets(comic);
  return sheets.length ? `/api/comics/${comic.id}/film?v=${filmKey(sheets)}` : null;
}

const num = (n: number) => String(Math.round(n * 1000) / 1000);

/**
 * The ffmpeg arguments that turn `inputs` (one picture per sheet, in order)
 * into the looping film at `out`.
 *
 * Each sheet is a clip of `hold + fade` seconds; each next one starts `hold`
 * after the last, so they overlap by a dissolve. The first sheet is put on
 * the end again, moving exactly as it did at the start, and the result is cut
 * from the middle of the first sheet's time alone to the same moment of its
 * copy: the last frame is one step before the first, and the film restarts
 * while a single sheet is on screen, where a restart shows least.
 *
 * The drift is resampled (the perspective filter), so a sheet moves by a
 * fraction of a pixel each frame. zoompan moves by whole pixels, which shows
 * as a shake on halftone dots.
 */
export function filmArgs(inputs: string[], out: string): string[] {
  if (inputs.length < 2) throw new Error("A film needs at least two sheets.");
  const { width: w, height: h, fps, hold, fade, drift } = FILM;
  const count = inputs.length;
  const clips = [...inputs, inputs[0]];
  const frames = Math.round((hold + fade) * fps);
  const graph = clips.map((_, i) => {
    const turn = i === count ? 0 : i;
    // Sheets take turns drifting closer and drifting back.
    const zoom = turn % 2 === 0 ? `(1+${drift}*on/${frames})` : `(${1 + drift}-${drift}*on/${frames})`;
    // The part of the sheet on screen: this far in from each edge, as a share of the sheet.
    const near = `(1-1/${zoom})/2`;
    const far = `(1-${near})`;
    const move = `perspective=x0='W*${near}':y0='H*${near}':x1='W*${far}':y1='H*${near}':x2='W*${near}':y2='H*${far}':x3='W*${far}':y3='H*${far}':sense=source:eval=frame:interpolation=cubic`;
    // Read and sized once, then held for its turn: the frames differ only in how far they have drifted.
    const held = `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h},format=yuv444p,loop=loop=${frames - 1}:size=1:start=0,setpts=N/${fps}/TB`;
    // The rate is stated again last: some ffmpeg builds forget it once a clip has been held and
    // re-timed, and the dissolve refuses a clip with none ("current rate of 1/0 is invalid").
    return `[${i}:v]${held},${move},setsar=1,format=yuv420p,fps=${fps}[v${i}]`;
  });
  let last = "v0";
  for (let k = 1; k <= count; k += 1) {
    graph.push(`[${last}][v${k}]xfade=transition=fade:duration=${num(fade)}:offset=${num(k * hold)}[x${k}]`);
    last = `x${k}`;
  }
  graph.push(`[${last}]trim=start=${num(fade + (hold - fade) / 2)}:duration=${num(count * hold)},setpts=PTS-STARTPTS[out]`);
  return [
    "-v", "error", "-y",
    ...clips.flatMap((file) => ["-framerate", String(fps), "-i", file]),
    "-filter_complex", graph.join(";"),
    "-map", "[out]",
    "-r", String(fps),
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "26",
    // A ceiling on its size: a film is sent whole, and a function may answer with 4.5 MB at most.
    "-maxrate", "1800k",
    "-bufsize", "3600k",
    // One keyframe, the first frame: another partway through shows as a flicker of sharpness.
    "-g", String(Math.ceil(FILM.most * hold * fps) + fps),
    "-sc_threshold", "0",
    "-pix_fmt", "yuv420p",
    "-movflags", "+faststart",
    "-an",
    out,
  ];
}

/**
 * The part of a file a `Range` header asks for: null when it asks for none
 * (send it whole), "bad" when it asks for what is not there (answer 416).
 */
export function byteRange(header: string | null, size: number): { start: number; end: number } | null | "bad" {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return "bad";
  if (!match[1]) {
    const tail = Number(match[2]);
    return tail > 0 ? { start: Math.max(size - tail, 0), end: size - 1 } : "bad";
  }
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start < size && start <= end ? { start, end } : "bad";
}
