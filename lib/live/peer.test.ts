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

test("a peer carries the name and party they give, tidied", () => {
  const p = mergePeer(undefined, "s1", { hero: "gale", input: "mouse", suited: true, name: "  Dylan\n", party: "g1", rev: 2 }, 1000);
  expect(p.name).toBe("Dylan");
  expect(p.party).toBe("g1");
  const q = mergePeer(undefined, "s2", { hero: "gale", input: "mouse" }, 1000);
  expect(q.name).toBe("");
  expect(q.party).toBe("");
});

test("a cursor that is not a hero is shown as the first hero", () => {
  const p = mergePeer(undefined, "s1", { hero: "x:<bad>", input: "mouse" }, 1000);
  expect(p.hero).toBe("volt");
  const forged = mergePeer(undefined, "s2", { hero: "x:20261208-one-a1", input: "mouse" }, 1000);
  expect(forged.hero).toBe("x:20261208-one-a1");
});

test("news that arrives late does not undo what came after it", () => {
  // The room's list runs seconds behind what people say directly.
  const peer = mergePeer(undefined, "s1", { hero: "hex", input: "mouse", suited: false, name: "Old", rev: 1 }, 1000);
  mergePeer(peer, "s1", { hero: "gale", input: "mouse", suited: true, name: "New", rev: 3 }, 2000);
  mergePeer(peer, "s1", { hero: "hex", input: "mouse", suited: false, name: "Old", rev: 2 }, 3000);
  expect(peer.name).toBe("New");
  expect(peer.hero).toBe("gale");
  expect(peer.suited).toBe(true);
  expect(peer.suitAt).toBe(2000);
});
