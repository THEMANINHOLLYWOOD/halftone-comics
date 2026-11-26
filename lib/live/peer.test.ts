import { expect, test } from "vitest";
import { mergePeer } from "./peer";

test("a newcomer already in their suit shows suited, with no suit-up to replay", () => {
  const p = mergePeer(undefined, "s1", { hero: "gale", input: "mouse", suited: true }, 1000);
  expect(p.suited).toBe(true);
  expect(p.suitAt).toBe(0);
  expect(p.hero).toBe("gale");
});

test("a newcomer who has not pressed yet is dormant", () => {
  const p = mergePeer(undefined, "s1", { hero: "gale", input: "mouse", suited: false }, 1000);
  expect(p.suited).toBe(false);
});

test("older clients that never say count as suited", () => {
  const p = mergePeer(undefined, "s1", { hero: "volt", input: "touch" }, 1000);
  expect(p.suited).toBe(true);
});

test("a dormant peer suiting up starts their suit-up now", () => {
  const before = mergePeer(undefined, "s1", { hero: "hex", input: "mouse", suited: false }, 1000);
  const after = mergePeer(before, "s1", { hero: "hex", input: "mouse", suited: true }, 4200);
  expect(after).toBe(before);
  expect(after.suited).toBe(true);
  expect(after.suitAt).toBe(4200);
});

test("staying suited does not replay the suit-up", () => {
  const peer = mergePeer(undefined, "s1", { hero: "hex", input: "mouse", suited: true }, 1000);
  mergePeer(peer, "s1", { hero: "hex", input: "mouse", suited: true }, 9000);
  expect(peer.suitAt).toBe(0);
});
