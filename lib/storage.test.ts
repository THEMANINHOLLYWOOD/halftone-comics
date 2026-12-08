import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, test } from "vitest";

// The local driver, in a folder of its own (the folder is read when the module loads).
const dir = await mkdtemp(path.join(os.tmpdir(), "comic-storage-test-"));
process.env.COMIC_LIBRARY_DIR = dir;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
const { readJson, writeJson, WriteConflictError } = await import("./storage");
const { createComic, listComics } = await import("./library");

afterAll(() => rm(dir, { recursive: true, force: true }));

test("many writes to one file at the same moment all succeed, and leave nothing behind", async () => {
  await Promise.all(Array.from({ length: 40 }, (_, i) => writeJson("t/busy.json", { i })));
  expect(typeof (await readJson<{ i: number }>("t/busy.json"))?.data.i).toBe("number");
  expect(await readdir(path.join(dir, "t"))).toEqual(["busy.json"]);
});

test("of two writers holding the same version, one wins and the other is told", async () => {
  await writeJson("t/once.json", { n: 0 });
  const { etag } = (await readJson("t/once.json"))!;
  const results = await Promise.allSettled([writeJson("t/once.json", { n: 1, by: "a" }, { ifMatch: etag }), writeJson("t/once.json", { n: 1, by: "bb" }, { ifMatch: etag })]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  expect(lost.reason).toBeInstanceOf(WriteConflictError);
});

test("two comics started at the same moment both reach the shelf", async () => {
  const comic = (id: string) => ({ id, title: id, era: "newsstand", collection: "new" as const, createdAt: new Date().toISOString(), status: "generating" as const, pages: [] });
  const ids = ["20261208-twin-a-aaaa", "20261208-twin-b-bbbb", "20261208-twin-c-cccc"];
  await Promise.all(ids.map((id) => createComic(comic(id))));
  const shelf = (await listComics()).map((c) => c.id);
  for (const id of ids) expect(shelf).toContain(id);
});
