import { expect, test } from "vitest";
import { copyJobRecord, copyRecord, mixRecord } from "./copy";
import type { Comic } from "./types";

const urls = (id: string, page: string, rev: number) => ({
  full: `/api/files/comics/${id}/${page}.r${rev}.png`,
  w1280: `/api/files/comics/${id}/${page}.r${rev}.w1280.jpg`,
  w640: `/api/files/comics/${id}/${page}.r${rev}.w640.jpg`,
  w320: `/api/files/comics/${id}/${page}.r${rev}.w320.jpg`,
});

const source: Comic = {
  id: "20261201-night-shift-ab12",
  title: "NIGHT SHIFT",
  era: "bronze",
  collection: "new",
  createdAt: "2026-12-01T20:00:00.000Z",
  status: "ready",
  progress: "Done",
  locked: true,
  artist: "openai/gpt-image-2.6-sunburst",
  pages: [
    { id: "cover", kind: "cover", status: "ready", rev: 2, urls: urls("20261201-night-shift-ab12", "cover", 2) },
    { id: "page-01", kind: "page", status: "ready", rev: 1, urls: urls("20261201-night-shift-ab12", "page-01", 1) },
    { id: "page-02", kind: "page", status: "failed", error: "The model declined." },
    { id: "back", kind: "back", status: "ready", rev: 1, urls: urls("20261201-night-shift-ab12", "back", 1) },
  ],
  share: { status: "ready", rev: 2, url: "/api/files/comics/20261201-night-shift-ab12/share.r2.jpg" },
  script: {
    title: "NIGHT SHIFT",
    tagline: "",
    logline: "",
    setting: "",
    characters: [],
    cover: { concept: "A diner at night.", blurb: "" },
    pages: [{ summary: "", panels: [{ shot: "wide", action: "A diner.", dialogue: [] }] }, { summary: "", panels: [{ shot: "close", action: "A cup.", dialogue: [] }] }],
    back: { concept: "An empty booth." },
  },
  pageSeq: 2,
};

test("a copy is a comic of its own: new id, new addresses, unlocked, and it says what it came from", () => {
  const { comic, files } = copyRecord(source, "20261208-night-shift-zz99", "2026-12-08T09:00:00.000Z");
  expect(comic.id).toBe("20261208-night-shift-zz99");
  expect(comic.copyOf).toBe(source.id);
  expect(comic.locked).toBeUndefined();
  expect(comic.createdAt).toBe("2026-12-08T09:00:00.000Z");
  expect(comic.status).toBe("ready");
  expect(comic.progress).toBeUndefined();
  expect(comic.title).toBe("NIGHT SHIFT");
  expect(comic.script).toEqual(source.script);
  expect(comic.pageSeq).toBe(2);
  expect(comic.pages[0].urls).toEqual(urls("20261208-night-shift-zz99", "cover", 2));
  expect(comic.pages[1].urls).toEqual(urls("20261208-night-shift-zz99", "page-01", 1));
  expect(comic.share?.url).toBe("/api/files/comics/20261208-night-shift-zz99/share.r2.jpg");
  // A sheet that never drew has nothing to copy, and stays ready to be drawn in the copy.
  expect(comic.pages[2]).toEqual({ id: "page-02", kind: "page", status: "failed", error: "The model declined." });
  // Every drawn file is copied, each exactly once, from the source's folder to the copy's.
  expect(files).toHaveLength(13);
  expect(new Set(files.map((f) => f.to)).size).toBe(13);
  for (const file of files) {
    expect(file.from.startsWith(`comics/${source.id}/`)).toBe(true);
    expect(file.to).toBe(file.from.replace(source.id, "20261208-night-shift-zz99"));
  }
});

test("copying never changes the comic it copies", () => {
  const before = JSON.stringify(source);
  const { comic } = copyRecord(source, "20261208-night-shift-zz99", "2026-12-08T09:00:00.000Z");
  comic.pages[0].urls!.full = "changed";
  comic.script!.pages[0].panels[0].action = "changed";
  expect(JSON.stringify(source)).toBe(before);
});

test("a comic that is not finished, or was not made here, cannot be copied", () => {
  expect(() => copyRecord({ ...source, status: "generating" }, "x", "now")).toThrow(/still being drawn/i);
  expect(() => copyRecord({ ...source, script: undefined }, "x", "now")).toThrow(/cannot be copied/i);
  expect(() => copyRecord({ ...source, collection: "classic" }, "x", "now")).toThrow(/cannot be copied/i);
});

test("the copy's job is at rest and points at its own reference files", () => {
  const job = {
    token: "live-token",
    heartbeat: 123456,
    origin: "https://comics.example",
    step: "draw",
    request: { prompt: "a story", era: "bronze", pages: 2, artist: "openai/gpt-image-2.6-sunburst" },
    ingest: { anything: true },
    refs: [
      { file: "private/aaaa/refs/cast-01.jpg", label: "ANA", role: "likeness" },
      { file: "private/aaaa/refs/scene-page-01-1.jpg", label: "the diner", role: "scene", sheet: "page-01" },
      { file: "somewhere/else.jpg", label: "odd", role: "scene" },
    ],
    extendFrom: 2,
  };
  const { job: next, files } = copyJobRecord(job, "private/aaaa", "private/bbbb");
  expect(next.token).toBe("");
  expect(next.heartbeat).toBe(0);
  expect(next.step).toBe("done");
  expect(next.extendFrom).toBeUndefined();
  expect(next.request).toEqual(job.request);
  expect((next.refs as { file: string }[]).map((r) => r.file)).toEqual(["private/bbbb/refs/cast-01.jpg", "private/bbbb/refs/scene-page-01-1.jpg"]);
  expect(files).toEqual([
    { from: "private/aaaa/refs/cast-01.jpg", to: "private/bbbb/refs/cast-01.jpg" },
    { from: "private/aaaa/refs/scene-page-01-1.jpg", to: "private/bbbb/refs/scene-page-01-1.jpg" },
  ]);
  // The source's record is untouched.
  expect(job.token).toBe("live-token");
  expect(job.refs[0].file).toBe("private/aaaa/refs/cast-01.jpg");
});

test("a copy's job has nothing of the original's to clean up", () => {
  const job = {
    token: "",
    heartbeat: 1,
    step: "done",
    ingest: {
      items: [
        { type: "upload", upload: { ref: "uploads/abc/file", name: "party.mov" } },
        { type: "link", url: "https://example.com/story" },
      ],
      cursor: 2,
      waiting: { name: "files/zz", mime: "video/mp4", type: "video", label: "party.mov", since: 5 },
      sources: [{ kind: "text", text: "notes" }],
      shown: [{ kind: "link", label: "example.com" }],
      notes: ["a note"],
      remoteFiles: ["files/zz", "files/yy"],
      videos: [{ ref: "uploads/abc/file", name: "party.mov" }],
      seconds: 12,
      photos: 0,
    },
    refs: [],
  };
  const { job: next } = copyJobRecord(job, "private/aaaa", "private/bbbb");
  const ingest = next.ingest as typeof job.ingest;
  // Finishing a change to the copy must never delete the original's uploads or its files at the model's.
  expect(ingest.remoteFiles).toEqual([]);
  expect(ingest.videos).toEqual([]);
  expect(ingest.items).toEqual([{ type: "link", url: "https://example.com/story" }]);
  expect(ingest.waiting).toBeUndefined();
  // What the comic was made from is still known to the copy.
  expect(ingest.sources).toEqual(job.ingest.sources);
  expect(ingest.shown).toEqual(job.ingest.shown);
  expect(ingest.notes).toEqual(["a note"]);
  // The source's record is untouched.
  expect(job.ingest.remoteFiles).toHaveLength(2);
  expect(job.ingest.items).toHaveLength(2);
  // A record without those lists (an old one) gets empty ones, so finishing the copy has lists to read.
  const old = copyJobRecord({ token: "", step: "done", ingest: { done: true }, refs: [] }, "private/aaaa", "private/bbbb").job.ingest as Record<string, unknown>;
  expect(old.remoteFiles).toEqual([]);
  expect(old.items).toEqual([]);
});

const twinB: Comic = {
  ...structuredClone(source),
  id: "20261201-night-shift-cd34",
  artist: "google/gemini-nano-banana-3",
  locked: undefined,
  pages: [
    { id: "cover", kind: "cover", status: "ready", rev: 1, urls: urls("20261201-night-shift-cd34", "cover", 1), artist: "google/gemini-nano-banana-3", cost: 0.05 },
    { id: "page-01", kind: "page", status: "ready", rev: 1, urls: urls("20261201-night-shift-cd34", "page-01", 1), artist: "google/gemini-nano-banana-3" },
    { id: "page-02", kind: "page", status: "ready", rev: 1, urls: urls("20261201-night-shift-cd34", "page-02", 1), artist: "google/gemini-nano-banana-3" },
    { id: "back", kind: "back", status: "ready", rev: 1, urls: urls("20261201-night-shift-cd34", "back", 1) },
  ],
  script: {
    ...structuredClone(source.script!),
    cover: { concept: "A neon diner sign.", blurb: "" },
    pages: [{ summary: "", panels: [{ shot: "wide", action: "Rain on glass.", dialogue: [] }] }, { summary: "", panels: [{ shot: "close", action: "A spoon.", dialogue: [] }] }],
  },
};

test("a mix takes the picked pages, drawing and words, from the other version and the rest from the base", () => {
  const { comic, files, fromB } = mixRecord(source, twinB, { cover: "b", "page-01": "a", "page-02": "b" }, "20261209-night-shift-mx01", "2026-12-09T09:00:00.000Z");
  expect(fromB).toEqual(["cover", "page-02"]);
  expect(comic.mixOf).toEqual([source.id, twinB.id]);
  expect(comic.copyOf).toBeUndefined();
  expect(comic.pages[0].urls).toEqual(urls("20261209-night-shift-mx01", "cover", 1));
  expect(comic.pages[0].artist).toBe("google/gemini-nano-banana-3");
  expect(comic.pages[0].cost).toBe(0.05);
  expect(comic.pages[1].urls).toEqual(urls("20261209-night-shift-mx01", "page-01", 1));
  // The base's failed page 2 is filled by the other version's drawing.
  expect(comic.pages[2].status).toBe("ready");
  expect(comic.script!.cover.concept).toBe("A neon diner sign.");
  expect(comic.script!.pages[0].panels[0].action).toBe("A diner.");
  expect(comic.script!.pages[1].panels[0].action).toBe("A spoon.");
  // The base's own cover files are not copied (the other's take their place), and no two files land on one address.
  expect(files.some((f) => f.from.startsWith(`comics/${source.id}/cover.`))).toBe(false);
  expect(files.filter((f) => f.from.startsWith(`comics/${twinB.id}/cover.`))).toHaveLength(4);
  expect(new Set(files.map((f) => f.to)).size).toBe(files.length);
});

test("a mix with nothing picked from the other version is refused", () => {
  expect(() => mixRecord(source, twinB, { cover: "a" }, "x", "now")).toThrow(/pick at least one/i);
});

test("a copy is nobody's twin", () => {
  expect(copyRecord({ ...source, pair: "abcd1234" }, "x", "now").comic.pair).toBeUndefined();
});
