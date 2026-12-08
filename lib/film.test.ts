import { expect, test } from "vitest";
import { byteRange, FILM, FILM_CACHE, filmArgs, filmKey, filmPath, filmSheets, filmUrl } from "./film";
import type { Comic, ComicPage } from "./types";

const sheet = (id: string, kind: ComicPage["kind"], rev = 1, status: ComicPage["status"] = "ready"): ComicPage => ({
  id,
  kind,
  status,
  rev,
  urls:
    status === "ready"
      ? {
          full: `/api/files/comics/c1/${id}.r${rev}.png`,
          w1280: `/api/files/comics/c1/${id}.r${rev}.w1280.jpg`,
          w640: `/api/files/comics/c1/${id}.r${rev}.w640.jpg`,
          w320: `/api/files/comics/c1/${id}.r${rev}.w320.jpg`,
        }
      : undefined,
});

const comic = (pages: ComicPage[]): Comic => ({ id: "c1", title: "T", era: "newsstand", collection: "new", createdAt: "2026-12-08T00:00:00.000Z", status: "ready", pages });

const story = (count: number) => Array.from({ length: count }, (_, i) => sheet(`page-${String(i + 1).padStart(2, "0")}`, "page"));

test("a comic's film is its cover and then its pages, in reading order, from the files in storage", () => {
  const sheets = filmSheets(comic([sheet("cover", "cover", 2), ...story(2), sheet("back", "back")]));
  expect(sheets).toEqual([
    { id: "cover", file: "comics/c1/cover.r2.w1280.jpg" },
    { id: "page-01", file: "comics/c1/page-01.r1.w1280.jpg" },
    { id: "page-02", file: "comics/c1/page-02.r1.w1280.jpg" },
  ]);
});

test("only drawn sheets are filmed, and a long comic is sampled from start to end", () => {
  const pages = [sheet("cover", "cover"), ...story(12), sheet("back", "back")];
  pages[2] = sheet("page-02", "page", 1, "failed");
  const ids = filmSheets(comic(pages)).map((s) => s.id);
  expect(ids).toHaveLength(FILM.most);
  expect(ids[0]).toBe("cover");
  expect(ids).not.toContain("page-02");
  expect(ids).not.toContain("back");
  // In reading order, none twice, and it reaches the last page.
  expect([...ids].sort()).toEqual([...new Set(ids)].sort());
  expect(ids.slice(1)).toEqual([...ids.slice(1)].sort());
  expect(ids[ids.length - 1]).toBe("page-12");
});

test("with no cover the pages still make a film; with one sheet or none there is no film", () => {
  expect(filmSheets(comic([sheet("cover", "cover", 1, "failed"), ...story(2)])).map((s) => s.id)).toEqual(["page-01", "page-02"]);
  expect(filmSheets(comic([sheet("cover", "cover")]))).toEqual([]);
  expect(filmSheets(comic([]))).toEqual([]);
  // A file that is not one of the site's own sheets is never read.
  const odd = sheet("cover", "cover");
  odd.urls!.w1280 = "https://elsewhere.example/cover.jpg";
  expect(filmSheets(comic([odd, ...story(2)])).map((s) => s.id)).toEqual(["page-01", "page-02"]);
});

test("the film is kept under a name that changes when any filmed sheet is redrawn", () => {
  const before = filmSheets(comic([sheet("cover", "cover"), ...story(2)]));
  const same = filmSheets(comic([sheet("cover", "cover"), ...story(2)]));
  const redrawn = filmSheets(comic([sheet("cover", "cover"), sheet("page-01", "page", 2), sheet("page-02", "page")]));
  expect(filmKey(before)).toBe(filmKey(same));
  expect(filmKey(before)).not.toBe(filmKey(redrawn));
  expect(filmKey(before)).toMatch(/^[a-z0-9]{6,12}$/);
  expect(filmPath("c1", filmKey(before))).toBe(`comics/c1/film.${filmKey(before)}.mp4`);
  expect(filmUrl(comic([sheet("cover", "cover"), ...story(2)]))).toBe(`/api/comics/c1/film?v=${filmKey(before)}`);
  expect(filmUrl(comic([sheet("cover", "cover")]))).toBeNull();
});

test("the film is cut so that its last frame runs into its first", () => {
  const inputs = ["a.jpg", "b.jpg", "c.jpg"];
  const args = filmArgs(inputs, "out.mp4");
  // Every sheet is an input, and the first one again at the end to close the loop.
  const given = args.flatMap((arg, i) => (arg === "-i" ? [args[i + 1]] : []));
  expect(given).toEqual(["a.jpg", "b.jpg", "c.jpg", "a.jpg"]);
  const graph = args[args.indexOf("-filter_complex") + 1];
  // One fade into each next sheet, the last of them back into the first.
  expect(graph.match(/xfade=/g)).toHaveLength(3);
  expect(graph).toContain(`offset=${FILM.hold}`);
  expect(graph).toContain(`offset=${FILM.hold * 3}`);
  // The first and the closing copy of the first sheet move the same way, or the join would jump.
  const moves = [...graph.matchAll(/\[(\d):v\][^;]*perspective=x0='([^']+)'/g)].map((m) => m[2]);
  expect(moves).toHaveLength(4);
  expect(moves[3]).toBe(moves[0]);
  // Next to each other, one sheet drifts closer and the next drifts back.
  expect(moves[1]).not.toBe(moves[0]);
  // Cut from the middle of the first sheet's time alone to the same moment of its copy at the end:
  // the film is as long as its sheets' turns, and it restarts on a still moment, not on a dissolve.
  expect(graph).toContain(`trim=start=${FILM.fade + (FILM.hold - FILM.fade) / 2}:duration=${FILM.hold * 3}`);
  // Plays everywhere a link preview does, starts before it has finished loading, and stays small.
  expect(args).toContain("libx264");
  expect(args[args.indexOf("-pix_fmt") + 1]).toBe("yuv420p");
  expect(args[args.indexOf("-movflags") + 1]).toBe("+faststart");
  expect(args).toContain("-an");
  expect(args[args.length - 1]).toBe("out.mp4");
  const rate = Number(args[args.indexOf("-maxrate") + 1].replace("k", ""));
  expect((rate * 1000 * FILM.hold * FILM.most) / 8).toBeLessThan(4_000_000);
  expect(() => filmArgs(["only.jpg"], "out.mp4")).toThrow();
});

test("a sheet drifts by a fraction of a pixel each frame, and nothing in the film pops", () => {
  const args = filmArgs(["a.jpg", "b.jpg"], "out.mp4");
  const graph = args[args.indexOf("-filter_complex") + 1];
  // zoompan moves a whole pixel at a time, which shakes; the drift is resampled instead.
  expect(graph).not.toContain("zoompan");
  expect(graph.match(/perspective=[^;]*eval=frame[^;]*interpolation=cubic/g)).toHaveLength(3);
  // Each picture is read and sized once, then held for its turn.
  const turn = Math.round((FILM.hold + FILM.fade) * FILM.fps);
  expect(graph.match(new RegExp(`loop=loop=${turn - 1}:size=1`, "g"))).toHaveLength(3);
  expect(args).not.toContain("-loop");
  // One keyframe, at the start: a second one partway through shows as a flicker of sharpness.
  expect(Number(args[args.indexOf("-g") + 1])).toBeGreaterThan(FILM.most * FILM.hold * FILM.fps);
  expect(args[args.indexOf("-sc_threshold") + 1]).toBe("0");
});

test("part of the film can be asked for, as players do", () => {
  expect(byteRange(null, 1000)).toBeNull();
  expect(byteRange("bytes=0-1", 1000)).toEqual({ start: 0, end: 1 });
  expect(byteRange("bytes=500-", 1000)).toEqual({ start: 500, end: 999 });
  expect(byteRange("bytes=-200", 1000)).toEqual({ start: 800, end: 999 });
  expect(byteRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 });
  // Nonsense, or a part that is not there: the caller answers 416.
  for (const bad of ["bytes=1000-", "bytes=5-2", "bytes=a-b", "items=0-1", "bytes=0-1,5-6", "bytes=-0"]) expect(byteRange(bad, 1000), bad).toBe("bad");
});

test("every sheet reaches the dissolve at a stated, constant frame rate", () => {
  // Some ffmpeg builds (the one on the server among them) forget a clip's frame rate once it has been
  // held and re-timed, and the dissolve refuses a clip with none: "current rate of 1/0 is invalid".
  const args = filmArgs(["a.jpg", "b.jpg", "c.jpg"], "out.mp4");
  const graph = args[args.indexOf("-filter_complex") + 1];
  const clips = graph.split(";").filter((part) => /^\[\d:v\]/.test(part));
  expect(clips).toHaveLength(4);
  for (const [i, clip] of clips.entries()) expect(clip.endsWith(`,fps=${FILM.fps}[v${i}]`), clip.slice(-60)).toBe(true);
});

test("a film is kept by the browser, never by the CDN in front of the site", () => {
  // The CDN answers a request for part of a film with the whole film (measured on Vercel, 8 December 2026),
  // and players that ask for parts (Safari, link previews) then refuse to play it. The site itself answers parts.
  // "public" alone is enough for the CDN to keep it (seen on the live site), so it says "private".
  expect(FILM_CACHE.split(",").map((part) => part.trim())).toContain("private");
  expect(FILM_CACHE).not.toMatch(/public|s-maxage|stale-while-revalidate/);
  expect(FILM_CACHE).toMatch(/\bmax-age=\d+/);
});
