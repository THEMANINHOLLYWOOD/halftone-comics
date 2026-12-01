import { expect, test } from "vitest";
import { explainFailure } from "./outage";

test("a suspended store is explained in plain words, as a temporary outage", () => {
  for (const raw of ["Vercel Blob: Failed to fetch blob: 403 Forbidden", "Your store is blocked", "Vercel Blob: This store has been suspended."]) {
    const said = explainFailure(new Error(raw));
    expect(said.status).toBe(503);
    expect(said.message).not.toMatch(/blob|403|vercel/i);
    expect(said.message).toMatch(/storage/i);
  }
});

test("any other failure is passed on as it is", () => {
  expect(explainFailure(new Error("Unknown comic: x"))).toEqual({ message: "Unknown comic: x", status: 500 });
  expect(explainFailure("plain text")).toEqual({ message: "plain text", status: 500 });
  expect(explainFailure(new Error("No such page"), 400)).toEqual({ message: "No such page", status: 400 });
});
