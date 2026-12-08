import { expect, test } from "vitest";
import { FILM, filmUrl } from "./film";
import { comicPath, parseComicPath, shareMeta } from "./share";
import type { Comic } from "./types";

function comic(over: Partial<Comic> = {}): Comic {
  return { id: "x", title: "CAT PATROL", tagline: "Nine lives", era: "newsstand", collection: "new", createdAt: "", status: "ready", pages: [], ...over };
}

test("comicPath and parseComicPath round-trip real ids", () => {
  expect(comicPath("20261117-cat-patrol-ab12")).toBe("/c/20261117-cat-patrol-ab12");
  expect(parseComicPath("/c/20261117-cat-patrol-ab12")).toBe("20261117-cat-patrol-ab12");
});

test("parseComicPath refuses anything that is not a comic id", () => {
  expect(parseComicPath("/c/../secrets")).toBeNull();
  expect(parseComicPath("/c/")).toBeNull();
  expect(parseComicPath("/")).toBeNull();
  expect(parseComicPath("/c/a/b")).toBeNull();
  expect(parseComicPath("/c/UPPER")).toBeNull();
});

test("shareMeta prefers the painted poster and is always absolute", () => {
  const painted = shareMeta(comic({ share: { status: "ready", url: "/api/files/comics/x/share.r1.jpg" } }));
  expect(painted.image).toBe("https://comics.inchipala.com/api/files/comics/x/share.r1.jpg");
  expect(shareMeta(comic({ share: { status: "pending" } })).image).toBe("https://comics.inchipala.com/api/og/x");
  expect(shareMeta(comic()).image).toBe("https://comics.inchipala.com/api/og/x");
});

test("a comic with two drawn sheets unfurls with its own looping film, and one without has none", () => {
  const drawn = (id: string, kind: "cover" | "page") => ({
    id,
    kind,
    status: "ready" as const,
    urls: { full: `/api/files/comics/x/${id}.r1.png`, w1280: `/api/files/comics/x/${id}.r1.w1280.jpg`, w640: "", w320: "" },
  });
  expect(shareMeta(comic()).film).toBeNull();
  expect(shareMeta(comic({ pages: [drawn("cover", "cover")] })).film).toBeNull();
  const made = comic({ pages: [drawn("cover", "cover"), drawn("page-01", "page")] });
  const film = shareMeta(made).film;
  // An address of its own, absolute, that changes when a sheet is redrawn; and the film's shape, for the player.
  expect(film?.url).toBe(`https://comics.inchipala.com${filmUrl(made)}`);
  expect(film?.url).toMatch(/\/api\/comics\/x\/film\?v=[a-z0-9]+$/);
  expect(film).toMatchObject({ width: FILM.width, height: FILM.height });
});

test("shareMeta words the card", () => {
  const meta = shareMeta(comic());
  expect(meta.title).toBe("CAT PATROL");
  expect(meta.description).toContain("Nine lives");
  // The site is named by its address, with no publisher mark or slogan.
  expect(meta.description).toContain("A comic made on comics.inchipala.com.");
  expect(meta.description).not.toMatch(/\bBRN\b|HOT COMIC/);
});
