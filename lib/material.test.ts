import { expect, test } from "vitest";
import { DEFAULT_ARTIST, HOUSES } from "./artists";
import { readMaterial } from "./material";

const google = HOUSES[1].artist;

test("a visitor may pick either house's model, and nothing else", () => {
  expect(readMaterial({ prompt: "a story", artist: google }).artist).toBe(google);
  expect(readMaterial({ prompt: "a story", artist: HOUSES[0].artist }).artist).toBe(HOUSES[0].artist);
  expect(readMaterial({ prompt: "a story", artist: "bfl/flux-3-image" }).artist).toBe(DEFAULT_ARTIST);
  expect(readMaterial({ prompt: "a story", artist: 12 }).artist).toBe(DEFAULT_ARTIST);
  expect(readMaterial({ prompt: "a story" }).artist).toBe(DEFAULT_ARTIST);
});

test("the admin may pick any model", () => {
  expect(readMaterial({ prompt: "a story", artist: "bfl/flux-3-image" }, { admin: true }).artist).toBe("bfl/flux-3-image");
  expect(readMaterial({ prompt: "a story", artist: "not a model" }, { admin: true }).artist).toBe(DEFAULT_ARTIST);
});
