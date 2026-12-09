import { expect, test } from "vitest";
import { roomName } from "./topic";

test("the live site's rooms are shared by everyone on it, whichever address they came by", () => {
  expect(roomName("shelf", "comics.inchipala.com", false)).toBe("place:shelf");
  expect(roomName("shelf", "andres-comics-studio.vercel.app", false)).toBe("place:shelf");
});

test("a copy of the site on someone's own machine keeps to rooms of its own", () => {
  expect(roomName("shelf", "localhost", true)).toBe("place:local:shelf");
  // A phone on the same network, looking at the dev server.
  expect(roomName("shelf", "192.168.1.20", true)).toBe("place:local:shelf");
  // A production build run locally is still not the live site.
  expect(roomName("shelf", "localhost", false)).toBe("place:local:shelf");
  expect(roomName("shelf", "127.0.0.1", false)).toBe("place:local:shelf");
  expect(roomName("comic:abc", "studio.localhost", false)).toBe("place:local:comic:abc");
});

test("a preview of a change keeps its people apart from the live site's", () => {
  expect(roomName("shelf", "halftone-comics-abc123.vercel.app", false, true)).toBe("place:preview:shelf");
  expect(roomName("shelf", "comics.inchipala.com", false, false)).toBe("place:shelf");
});
