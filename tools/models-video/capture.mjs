#!/usr/bin/env node
// Films scene.html frame by frame in headless Chrome and encodes the result.
//
//   node tools/models-video/capture.mjs                        # the whole film
//   node tools/models-video/capture.mjs --stills 0,4.3,7.5 --out /tmp/stills
//
// Every run also writes cues.json: the moments in the film that sound.mjs puts
// a sound under. If sound/mix.wav is there (sound.mjs makes it), the film is
// encoded with it; otherwise it is silent.
//
// Options: --fps 60, --scale 2 (draws at twice the size, then shrinks: smoother
// edges and motion), --jobs 6 (browser tabs filming at once), --out <file|dir>,
// --sound <wav|none>, --keep (leave the frames in .frames/ for another encode).

import { createServer } from "node:http";
import { readFile, mkdir, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { extname, join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { readdirSync, existsSync } from "node:fs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const require = createRequire(join(ROOT, "package.json"));

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") ? true : all[i + 1] ?? true]] : acc), []),
);
const FPS = Number(args.fps ?? 60);
const SCALE = Number(args.scale ?? 2);
const JOBS = Number(args.jobs ?? 6);
const STILLS = typeof args.stills === "string" ? args.stills.split(",").map(Number) : null;
const OUT = resolve(args.out ?? (STILLS ? join(HERE, "stills") : join(HERE, "one-story-two-models.mp4")));
const SOUND = args.sound === "none" ? null : resolve(typeof args.sound === "string" ? args.sound : join(HERE, "sound", "mix.wav"));
const FRAMES = join(HERE, ".frames");

function loadPlaywright() {
  try { return require("playwright-core"); } catch {}
  // fall back to the copy npx keeps for the Playwright MCP server
  const npx = join(homedir(), ".npm/_npx");
  for (const d of existsSync(npx) ? readdirSync(npx) : []) {
    const p = join(npx, d, "node_modules/playwright-core");
    if (existsSync(p)) return require(p);
  }
  throw new Error("playwright-core not found: npm i -D playwright-core");
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".png": "image/png" };
function serve() {
  return new Promise((ok) => {
    const server = createServer(async (req, res) => {
      try {
        const path = join(HERE, decodeURIComponent(new URL(req.url, "http://x").pathname));
        if (!path.startsWith(HERE)) throw new Error("outside");
        const body = await readFile(path);
        res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
        res.end(body);
      } catch {
        res.writeHead(404); res.end();
      }
    });
    server.listen(0, "127.0.0.1", () => ok(server));
  });
}

async function openTab(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: SCALE });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(url);
  await page.evaluate(() => window.ready);
  return page;
}

async function shoot(page, t, file) {
  await page.evaluate((x) => window.renderAt(x), t);
  const buf = await page.screenshot({ type: "jpeg", quality: 94, clip: { x: 0, y: 0, width: 1920, height: 1080 } });
  await writeFile(file, buf);
}

function run(cmd, argv) {
  return new Promise((ok, bad) => {
    const p = spawn(cmd, argv, { stdio: ["ignore", "inherit", "inherit"] });
    p.on("exit", (code) => (code === 0 ? ok() : bad(new Error(`${cmd} exited ${code}`))));
  });
}

const { chromium } = loadPlaywright();
const server = await serve();
const url = `http://127.0.0.1:${server.address().port}/scene.html`;
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: "chrome" }); }

try {
  const first = await openTab(browser, url);
  const { seconds, cues } = await first.evaluate(() => ({ seconds: window.FILM_SECONDS, cues: window.CUES }));
  await writeFile(join(HERE, "cues.json"), JSON.stringify({ seconds, cues }, null, 2) + "\n");

  if (STILLS) {
    await mkdir(OUT, { recursive: true });
    for (const t of STILLS) {
      const file = join(OUT, `t${t.toFixed(2).padStart(5, "0")}.jpg`);
      await shoot(first, t, file);
      console.log(file);
    }
  } else {
    const total = Math.round(seconds * FPS);
    await rm(FRAMES, { recursive: true, force: true });
    await mkdir(FRAMES, { recursive: true });
    const tabs = [first, ...(await Promise.all(Array.from({ length: JOBS - 1 }, () => openTab(browser, url))))];
    let next = 0, done = 0;
    const started = Date.now();
    await Promise.all(tabs.map(async (page) => {
      while (next < total) {
        const i = next++;
        await shoot(page, i / FPS, join(FRAMES, `f${String(i).padStart(5, "0")}.jpg`));
        done++;
        if (done % 60 === 0) {
          const rate = done / ((Date.now() - started) / 1000);
          process.stdout.write(`\r${done}/${total} frames, ${rate.toFixed(1)}/s, ${Math.round((total - done) / rate)} s left   `);
        }
      }
    }));
    const ffmpeg = require("ffmpeg-static");
    const sound = SOUND && existsSync(SOUND) ? SOUND : null;
    console.log(`\nencoding ${OUT}${sound ? " with sound" : " (silent: no sound/mix.wav)"}`);
    await mkdir(dirname(OUT), { recursive: true });
    await run(ffmpeg, [
      "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(FRAMES, "f%05d.jpg"),
      ...(sound ? ["-i", sound] : []),
      "-vf", "scale=1920:1080:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
      "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-profile:v", "high", "-level", "4.2", "-tune", "film",
      // X wants a key frame at least every few seconds; one a second also keeps scrubbing exact
      "-g", String(FPS), "-keyint_min", String(FPS), "-sc_threshold", "0",
      ...(sound ? ["-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2"] : []),
      "-t", String(seconds), "-movflags", "+faststart", OUT,
    ]);
    if (!args.keep) await rm(FRAMES, { recursive: true, force: true });
    console.log(OUT);
  }
} finally {
  await browser.close();
  server.close();
}
