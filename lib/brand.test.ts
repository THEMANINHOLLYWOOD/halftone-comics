import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { BRAND } from "./brand";
import { ERAS } from "./eras";

// The site is for everyone: nothing personal to its owner ships in it.
const PERSONAL = /andres|andycruz|gmail\.com|tyler|bohdan|likescomics/i;
// The publisher mark the covers used to carry, and its slogan.
const OLD_MARK = /\bBRN\b|HOT COMIC FROM/;
const SHIPPED = ["app", "components", "lib", "public"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx|css|json|svg|txt)$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

test("no personal names or studio branding in anything that ships", () => {
  const hits = SHIPPED.flatMap(files).filter((path) => PERSONAL.test(readFileSync(path, "utf8")));
  expect(hits).toEqual([]);
});

test("the site goes by its plain name: no publisher mark, no slogan", () => {
  expect(BRAND.name).toBe("Comics");
  expect(BRAND.address).toBe("comics.inchipala.com");
  expect(Object.keys(BRAND).sort()).toEqual(["address", "name", "tagline"]);
  expect(Object.values(BRAND).join(" ")).not.toMatch(PERSONAL);
});

test("the old publisher mark is gone from everything that ships", () => {
  const hits = SHIPPED.flatMap(files).filter((path) => OLD_MARK.test(readFileSync(path, "utf8")));
  expect(hits).toEqual([]);
});

test("no era asks for a publisher's name on its covers, and each keeps its period furniture", () => {
  for (const era of ERAS) {
    expect(`${era.id}: ${era.cover} ${era.back}`).not.toMatch(/imprint|publisher/i);
    // Price, issue or volume number, barcode, masthead: something of the period is still asked for.
    expect(`${era.id}: ${era.cover}`).toMatch(/¢|\$|issue number|volume number|no\. 1|barcode|masthead|banner/i);
  }
});
