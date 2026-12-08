import { expect, test } from "vitest";
import { isTransient, looseJson } from "./gemini";

test("an answer that is JSON, fenced JSON or JSON with words around it is read", () => {
  expect(looseJson('{"a":1}')).toEqual({ a: 1 });
  expect(looseJson('```json\n{"a":[1,2]}\n```')).toEqual({ a: [1, 2] });
  expect(looseJson('Here is what I found:\n{"findings":[{"name":"x {y}"}]}\nHope that helps.')).toEqual({ findings: [{ name: "x {y}" }] });
});

test("an answer with no JSON object in it is nothing", () => {
  expect(looseJson("")).toBeNull();
  expect(looseJson(undefined)).toBeNull();
  expect(looseJson("I could not find anything.")).toBeNull();
  expect(looseJson("{ not json }")).toBeNull();
  expect(looseJson("[1,2,3]")).toBeNull();
});

test("an error that says whether to try again is believed", () => {
  expect(isTransient(Object.assign(new Error("x"), { status: 429 }))).toBe(true);
  expect(isTransient(Object.assign(new Error("x"), { status: 429, retryable: false }))).toBe(false);
  expect(isTransient(Object.assign(new Error("x"), { status: 400, retryable: true }))).toBe(true);
  expect(isTransient(new Error("bad request"))).toBe(false);
});
