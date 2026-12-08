import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, expect, test } from "vitest";
import type { Comic, ComicPage } from "./types";

// The local driver, in a folder of its own (the folder is read when the module loads).
const dir = await mkdtemp(path.join(os.tmpdir(), "comic-film-test-"));
process.env.COMIC_LIBRARY_DIR = dir;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
const { readBytes, removePaths, writeBytes } = await import("./storage");
const { filmKey, filmPath, filmSheets } = await import("./film");
const { comicFilm, whyFailed } = await import("./film-make");
const { hasFfmpeg } = await import("./video");

afterAll(() => rm(dir, { recursive: true, force: true }));

const ID = "20261208-film-test-aaaa";

/** A drawn sheet, with a small picture of one flat colour in storage where its record says. */
async function sheet(id: string, kind: ComicPage["kind"], rev: number, colour: string): Promise<ComicPage> {
  const file = `comics/${ID}/${id}.r${rev}.w1280.jpg`;
  await writeBytes(file, await sharp({ create: { width: 320, height: 480, channels: 3, background: colour } }).jpeg().toBuffer(), "image/jpeg");
  return { id, kind, status: "ready", rev, urls: { full: "", w1280: `/api/files/${file}`, w640: "", w320: "" } };
}

const comic = (pages: ComicPage[], status: Comic["status"] = "ready"): Comic => ({ id: ID, title: "Film Test", era: "newsstand", collection: "new", createdAt: "2026-12-08T00:00:00.000Z", status, pages });

const isMp4 = (film: Buffer | null) => film?.subarray(4, 8).toString("latin1") === "ftyp";

test.skipIf(!(await hasFfmpeg()))(
  "a comic's film is made once, kept with the comic, and made again (in place of the old one) when a sheet is redrawn",
  async () => {
    const cover = await sheet("cover", "cover", 1, "#c8102e");
    const first = comic([cover, await sheet("page-01", "page", 1, "#1d4ed8"), await sheet("page-02", "page", 1, "#f5c518")]);

    // Nothing is filmed while a comic is still being drawn.
    expect(await comicFilm(comic(first.pages, "generating"))).toBeNull();

    const film = await comicFilm(first);
    expect(isMp4(film)).toBe(true);
    const kept = filmPath(ID, filmKey(filmSheets(first)));
    expect((await readBytes(kept))?.equals(film!)).toBe(true);

    // Asked for again it is read, not made: the sheets it was made from can even be gone.
    await removePaths([`comics/${ID}/page-02.r1.w1280.jpg`]);
    expect((await comicFilm(first))?.equals(film!)).toBe(true);

    // A sheet is redrawn: the comic has a new film, and the old one is not left behind.
    const redrawn = comic([cover, first.pages[1], await sheet("page-02", "page", 2, "#16a34a")]);
    const next = await comicFilm(redrawn);
    expect(isMp4(next)).toBe(true);
    expect(next!.equals(film!)).toBe(false);
    expect(await readBytes(filmPath(ID, filmKey(filmSheets(redrawn))))).not.toBeNull();
    expect(await readBytes(kept)).toBeNull();
  },
  60_000,
);

test.skipIf(!(await hasFfmpeg()))("a film that cannot be made in the time given is given up on, and nothing is kept", async () => {
  const pages = [await sheet("cover", "cover", 3, "#111111"), await sheet("page-01", "page", 3, "#eeeeee")];
  const hurried = comic(pages);
  expect(await comicFilm(hurried, 1)).toBeNull();
  expect(await readBytes(filmPath(ID, filmKey(filmSheets(hurried))))).toBeNull();
});

test("a film that fails says why in the log: how ffmpeg ended and the last thing it said, not its own command line", () => {
  const command = `Command failed: /var/task/node_modules/ffmpeg-static/ffmpeg ${"-framerate 30 -i /tmp/comic-film-x/sheet-0.jpg ".repeat(12)}`;
  const said = "[AVFilterGraph @ 0x1] No such filter: 'perspective'\nError initializing complex filters.\n";
  expect(whyFailed(Object.assign(new Error(`${command}\n${said}`), { code: 1, stderr: said }))).toBe(
    "exit 1: [AVFilterGraph @ 0x1] No such filter: 'perspective'\nError initializing complex filters.",
  );
  // Stopped from outside (out of time, out of memory): it said nothing, so how it ended is the reason.
  expect(whyFailed(Object.assign(new Error(command), { code: null, signal: "SIGKILL", stderr: "" }))).toBe("killed by SIGKILL");
  // A long complaint keeps its start, where ffmpeg names the cause, and its end; what it repeats in between is dropped.
  const long = `[Parsed_xfade_7 @ 0x1] the real cause\n${"[fc#0 @ 0x2] Task finished with error code: -22 (Invalid argument)\n".repeat(60)}Conversion failed!`;
  const why = whyFailed(Object.assign(new Error(command), { code: 234, stderr: long }));
  expect(why.startsWith("exit 234: [Parsed_xfade_7 @ 0x1] the real cause")).toBe(true);
  expect(why.endsWith("Conversion failed!")).toBe(true);
  expect(why.length).toBeLessThanOrEqual(900);
  // Anything else that goes wrong (a sheet that cannot be written, say) is reported as it is.
  expect(whyFailed(new Error("ENOSPC: no space left on device"))).toBe("ENOSPC: no space left on device");
});
