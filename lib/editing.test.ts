import { expect, test } from "vitest";
import { carryDrafts, changeDraft, draftKey, draftsNow } from "./editing";
import type { Comic, ComicPage } from "./types";

const page = (id: string, kind: ComicPage["kind"] = "page"): ComicPage => ({ id, kind, status: "ready", rev: 1 });
const comic = (id: string, pages: ComicPage[]): Comic => ({ id, title: "T", era: "newsstand", collection: "new", createdAt: "", status: "ready", pages });

test("when a change goes into a copy, the changes not sent yet go with it", () => {
  const original = comic("orig", [page("cover", "cover"), page("page-01"), page("page-02"), page("page-03")]);
  // The copy was made after page 3 had been removed from the original elsewhere: it has no such page.
  const copy = comic("copy", [page("cover", "cover"), page("page-01"), page("page-02")]);
  changeDraft(draftKey("orig", "page-01"), { note: "sent just now" });
  changeDraft(draftKey("orig", "page-02"), { note: "still waiting" });
  changeDraft(draftKey("orig", "page-03"), { note: "for a page the copy lacks" });
  changeDraft(draftKey("other", "page-01"), { note: "another comic's" });

  carryDrafts(original, copy, "page-01");

  const now = draftsNow();
  // What was waiting is now the copy's, word for word.
  expect(now[draftKey("copy", "page-02")]?.note).toBe("still waiting");
  // The one that was just sent is not sent twice, and nothing stays behind on the original.
  expect(now[draftKey("copy", "page-01")]).toBeUndefined();
  expect(Object.keys(now).filter((key) => key.startsWith("orig:"))).toEqual([]);
  // A page the copy does not have has nowhere to go.
  expect(now[draftKey("copy", "page-03")]).toBeUndefined();
  // Other comics' drafts are not touched.
  expect(now[draftKey("other", "page-01")]?.note).toBe("another comic's");
});

test("carrying to the same comic changes nothing", () => {
  const same = comic("same", [page("page-01")]);
  changeDraft(draftKey("same", "page-01"), { note: "keep me" });
  carryDrafts(same, same);
  expect(draftsNow()[draftKey("same", "page-01")]?.note).toBe("keep me");
});
