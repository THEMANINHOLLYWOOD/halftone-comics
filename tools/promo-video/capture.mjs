#!/usr/bin/env node
// Films scene.html frame by frame in headless Chrome and encodes the result.
//
//   node tools/promo-video/capture.mjs                       # the whole film
//   node tools/promo-video/capture.mjs --stills 3,9.5,17 --out /tmp/stills
//
// A full render writes two files from the same frames: the 1080p film (--out,
// here by default) and a 720p copy for the site's link preview (--web, by
// default public/comics-made-live.mp4; --web none skips it).
//
// Options: --fps 60, --scale 2 (draws at twice the size, then shrinks: smoother
// edges and motion), --jobs 6 (browser tabs filming at once), --out <file|dir>.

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
const OUT = resolve(args.out ?? (STILLS ? join(HERE, "stills") : join(HERE, "comics-made-live.mp4")));
const WEB = args.web === "none" ? null : resolve(typeof args.web === "string" ? args.web : join(ROOT, "public", "comics-made-live.mp4"));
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
  const buf = await page.screenshot({ type: "jpeg", quality: 93, clip: { x: 0, y: 0, width: 1920, height: 1080 } });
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
  if (STILLS) {
    await mkdir(OUT, { recursive: true });
    const page = await openTab(browser, url);
    for (const t of STILLS) {
      const file = join(OUT, `t${t.toFixed(2).padStart(5, "0")}.jpg`);
      await shoot(page, t, file);
      console.log(file);
    }
  } else {
    const seconds = await (await openTab(browser, url)).evaluate(() => window.FILM_SECONDS);
    const total = Math.round(seconds * FPS);
    await rm(FRAMES, { recursive: true, force: true });
    await mkdir(FRAMES, { recursive: true });
    const tabs = await Promise.all(Array.from({ length: JOBS }, () => openTab(browser, url)));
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
    const encode = async (file, size, crf) => {
      console.log(`\nencoding ${file}`);
      await mkdir(dirname(file), { recursive: true });
      await run(ffmpeg, [
        "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(FRAMES, "f%05d.jpg"),
        "-vf", `scale=${size}:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p`,
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
        "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), "-profile:v", "high", "-tune", "film",
        "-movflags", "+faststart", file,
      ]);
    };
    await encode(OUT, "1920:1080", 19);
    if (WEB) await encode(WEB, "1280:720", 23);
    await rm(FRAMES, { recursive: true, force: true });
    console.log([OUT, WEB].filter(Boolean).join("\n"));
  }
} finally {
  await browser.close();
  server.close();
}
