import { expect, test } from "vitest";
import { ARTISTS, DEFAULT_ARTIST, drawnBy, HOUSES, housesFor, publicArtist } from "./artists";

test("anyone may choose between two houses: each maker's best model", () => {
  expect(HOUSES.map((h) => h.key)).toEqual(["openai", "google"]);
  for (const house of HOUSES) {
    const artist = ARTISTS.find((a) => a.id === house.artist);
    expect(artist, house.artist).toBeDefined();
    expect(artist!.id.split("/")[0]).toBe(house.key);
  }
  // The house that draws when nobody chooses is the default artist.
  expect(HOUSES[0].artist).toBe(DEFAULT_ARTIST);
});

test("Google's house draws with its newest image model, sent the way that model takes a sheet", () => {
  const google = HOUSES.find((h) => h.key === "google")!;
  expect(google.artist).toBe("google/gemini-nano-banana-3");
  const artist = ARTISTS.find((a) => a.id === google.artist)!;
  // A chat model that answers with a picture, sized by shape, and it takes the references a sheet is drawn from.
  expect(artist).toMatchObject({ name: "Nano Banana 3", maker: "Google", api: "text", sizing: "aspect" });
  expect(artist.refs).toBeGreaterThanOrEqual(8);
  // The model it replaced can still be asked for by name (the admin's list).
  expect(ARTISTS.some((a) => a.id === "google/gemini-3-pro-image")).toBe(true);
});

test("a choice of one house draws one comic; both draws one with each", () => {
  expect(drawnBy("openai")).toEqual([HOUSES[0].artist]);
  expect(drawnBy("google")).toEqual([HOUSES[1].artist]);
  expect(drawnBy("both")).toEqual([HOUSES[0].artist, HOUSES[1].artist]);
  // Anything else is the default, once.
  expect(drawnBy("everything")).toEqual([DEFAULT_ARTIST]);
  expect(drawnBy(undefined)).toEqual([DEFAULT_ARTIST]);
});

test("only the two houses' models are open to everyone", () => {
  expect(publicArtist(HOUSES[0].artist)).toBe(HOUSES[0].artist);
  expect(publicArtist(HOUSES[1].artist)).toBe(HOUSES[1].artist);
  expect(publicArtist("bfl/flux-3-image")).toBeNull();
  expect(publicArtist("")).toBeNull();
  expect(publicArtist(7)).toBeNull();
});

test("a house is offered only when this server holds its key", () => {
  expect(housesFor({ openai: true, gemini: true }).map((h) => h.key)).toEqual(["openai", "google"]);
  expect(housesFor({ openai: true, gemini: false }).map((h) => h.key)).toEqual(["openai"]);
  expect(housesFor({ openai: false, gemini: true }).map((h) => h.key)).toEqual(["google"]);
  expect(housesFor({ openai: false, gemini: false })).toEqual([]);
});

test("a sheet's label names the house that drew it, or the maker of any other model", async () => {
  const { madeBy, houseOf } = await import("./artists");
  expect(madeBy("openai/gpt-image-2.6-sunburst")).toEqual({ key: "openai", label: "OpenAI" });
  expect(madeBy("google/gemini-nano-banana-3")).toEqual({ key: "google", label: "Google" });
  expect(madeBy("google/gemini-3-pro-image")).toEqual({ key: "google", label: "Google" });
  expect(madeBy("bfl/flux-3-image-klein")).toEqual({ key: null, label: "Black Forest Labs" });
  expect(madeBy(undefined)).toBeNull();
  expect(houseOf("google/gemini-nano-banana-3")).toBe("google");
  expect(houseOf(undefined)).toBeNull();
});

test("when one house cannot draw, the other one does, if this server reaches it", async () => {
  const { fallbackArtist } = await import("./artists");
  const both = { openai: true, gemini: true };
  expect(fallbackArtist("google/gemini-nano-banana-3", both)).toBe("openai/gpt-image-2.6-sunburst");
  expect(fallbackArtist("openai/gpt-image-2.6-sunburst", both)).toBe("google/gemini-nano-banana-3");
  expect(fallbackArtist("google/gemini-3-pro-image", both)).toBe("openai/gpt-image-2.6-sunburst");
  expect(fallbackArtist("openai/gpt-image-2.6-sunburst", { openai: true, gemini: false })).toBeNull();
  expect(fallbackArtist("bfl/flux-3-image-klein", both)).toBeNull();
});
