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
