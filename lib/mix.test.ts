// A mix made end to end against the local store: both twins are read, the
// mix gets its own files, and neither twin changes.
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { Comic } from "./types";

let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "mix-"));
  vi.stubEnv("COMIC_LIBRARY_DIR", dir);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
  vi.stubEnv("BLOB_STORE_ID", "");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const sheet = (id: string, page: string) => ({
  full: `/api/files/comics/${id}/${page}.r1.png`,
  w1280: `/api/files/comics/${id}/${page}.r1.w1280.jpg`,
  w640: `/api/files/comics/${id}/${page}.r1.w640.jpg`,
  w320: `/api/files/comics/${id}/${page}.r1.w320.jpg`,
});

const twin = (id: string, artist: string, word: string): Comic => ({
  id,
  title: "TIDE",
  era: "newsstand",
  collection: "new",
  createdAt: "2026-12-09T15:05:55.000Z",
  status: "ready",
  artist,
  pair: "pairpair01",
  pages: ["cover", "page-01", "back"].map((p) => ({ id: p, kind: p === "cover" ? "cover" : p === "back" ? "back" : "page", status: "ready", rev: 1, artist, urls: sheet(id, p) })) as Comic["pages"],
  script: {
    title: "TIDE",
    tagline: "",
    logline: "",
    setting: "",
    characters: [],
    cover: { concept: `${word} cover`, blurb: "" },
    pages: [{ summary: "", panels: [{ shot: "wide", action: `${word} page`, dialogue: [] }] }],
    back: { concept: `${word} back` },
  },
});

test("a mix is a new comic with the picked page's own files; both twins stay as they were", async () => {
  vi.resetModules();
  const { createComic, getComic } = await import("./library");
  const { writeBytes, writeJson, readBytes } = await import("./storage");
  const { privateFolder } = await import("./auth");
  const { mixComics } = await import("./duplicate");

  const a = twin("20261209-tide-aaaa", "openai/gpt-image-2.6-sunburst", "openai");
  const b = twin("20261209-tide-bbbb", "google/gemini-nano-banana-3", "google");
  for (const c of [a, b]) {
    await createComic(c);
    await writeJson(`${privateFolder(c.id)}/job.json`, { token: "", heartbeat: 0, step: "done", refs: [] });
    for (const p of c.pages) {
      for (const url of Object.values(p.urls!)) await writeBytes(url.replace("/api/files/", ""), Buffer.from(`${c.id}:${url}`), "image/png");
    }
  }

  const mix = await mixComics(a.id, b.id, { "page-01": "b" });
  expect(mix.mixOf).toEqual([a.id, b.id]);
  const page = mix.pages.find((p) => p.id === "page-01")!;
  expect(page.artist).toBe("google/gemini-nano-banana-3");
  const bytes = await readBytes(page.urls!.w640.replace("/api/files/", ""));
  expect(bytes?.toString()).toContain(b.id);
  const cover = await readBytes(mix.pages[0].urls!.w640.replace("/api/files/", ""));
  expect(cover?.toString()).toContain(a.id);
  expect((await getComic(mix.id)).script?.pages[0].panels[0].action).toBe("google page");
  expect((await getComic(a.id)).pages[1].artist).toBe("openai/gpt-image-2.6-sunburst");
  await expect(mixComics(a.id, b.id, {})).rejects.toThrow(/pick at least one/i);
});
