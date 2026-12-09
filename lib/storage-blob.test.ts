import { afterEach, expect, test, vi } from "vitest";

// The Blob driver, against a store kept in memory that answers a stale `ifMatch`
// the way Vercel Blob does: with its own BlobPreconditionFailedError. Like the
// real store, a read comes back compressed, so its etag is the weak W/"…" form,
// while a write's `ifMatch` is checked against the strong "…" form.
const store = new Map<string, { body: string; etag: string }>();
let version = 0;
let puts = 0;
const pause = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 5));

vi.mock("@vercel/blob", async (importOriginal) => {
  const real = await importOriginal<typeof import("@vercel/blob")>();
  return {
    ...real,
    async get(pathname: string) {
      await pause();
      const held = store.get(pathname);
      if (!held) return null;
      return {
        statusCode: 200,
        stream: new Blob([held.body]).stream(),
        blob: { pathname, etag: `W/${held.etag}` },
      };
    },
    async put(pathname: string, body: string, options: { ifMatch?: string }) {
      puts += 1;
      await pause();
      const held = store.get(pathname);
      if (options.ifMatch && held?.etag !== options.ifMatch) throw new real.BlobPreconditionFailedError();
      version += 1;
      store.set(pathname, { body, etag: `"v${version}"` });
      return { pathname, url: `https://x.private.blob.vercel-storage.com/${pathname}` };
    },
    async del() {},
  };
});

process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
const { readJson, writeJson, WriteConflictError } = await import("./storage");
const { createComic, listComics } = await import("./library");

afterEach(() => {
  store.clear();
  puts = 0;
});

test("a stale version is reported as a write conflict, not as Blob's own error", async () => {
  await writeJson("t/once.json", { n: 0 });
  const { etag } = (await readJson("t/once.json"))!;
  await writeJson("t/once.json", { n: 1 }, { ifMatch: etag });
  await expect(writeJson("t/once.json", { n: 2 }, { ifMatch: etag })).rejects.toBeInstanceOf(WriteConflictError);
});

test("two comics started at the same moment both reach the shelf", async () => {
  const comic = (id: string) => ({ id, title: id, era: "newsstand", collection: "new" as const, createdAt: new Date().toISOString(), status: "generating" as const, pages: [] });
  await createComic(comic("20261208-first-aaaa"));
  const ids = ["20261208-twin-a-aaaa", "20261208-twin-b-bbbb", "20261208-twin-c-cccc"];
  await Promise.all(ids.map((id) => createComic(comic(id))));
  const shelf = (await listComics()).map((c) => c.id);
  for (const id of [...ids, "20261208-first-aaaa"]) expect(shelf).toContain(id);
  // The race really happened: some index writes lost and were tried again.
  expect(puts).toBeGreaterThan(8);
});
