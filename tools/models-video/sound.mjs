#!/usr/bin/env node
// The film's sound. Every sound is made by ElevenLabs from a line of text,
// then put under the moment in cues.json it belongs to (capture.mjs writes
// that file from the scene, so picture and sound share one clock).
//
//   node tools/models-video/sound.mjs                    # make what is missing, mix, put it on the film
//   node tools/models-video/sound.mjs --fresh bell,turn  # new takes of those two, then mix
//   node tools/models-video/sound.mjs --fresh all
//   node tools/models-video/sound.mjs --mix              # mix what is already in sound/raw, make nothing
//   node tools/models-video/sound.mjs --list             # the sounds, their text and what they cost
//
// Needs ELEVENLABS_API_KEY in the environment or in .env.local. Sounds that are
// already in sound/raw are kept, so a second run costs nothing.
//
// Options: --film <mp4|none> (the film to put the sound on), --model <id>
// (ElevenLabs sound model; theirs by default).

import { readFileSync, existsSync } from "node:fs";
import { mkdir, writeFile, rename, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const require = createRequire(join(ROOT, "package.json"));
const FFMPEG = require("ffmpeg-static");
const RAW = join(HERE, "sound", "raw");
const MIX = join(HERE, "sound", "mix.wav");
const RATE = 48000;
const CREDITS_PER_SECOND = 40; // what ElevenLabs charges when a length is asked for
const LOUDNESS = -16; // LUFS, about what phones and feeds expect
const CEILING = -1.5; // dBFS, room for the AAC encoder

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") ? true : all[i + 1] ?? true]] : acc), []),
);
const FILM = args.film === "none" ? null : resolve(typeof args.film === "string" ? args.film : join(HERE, "one-story-two-models.mp4"));

// What ElevenLabs is asked for. `seconds` is the length asked for (0.5 to 30);
// `influence` is how literally the text is followed (0 to 1).
const SOUNDS = {
  bed: { seconds: 17, influence: 0.3, text: "Quiet room tone of a small print studio at night, with a warm, soft, sustained low synth pad underneath. Steady and even from start to finish. No melody, no rhythm, no voices, no sudden sounds." },
  click: { seconds: 0.5, influence: 0.7, text: "One soft, crisp click of a computer mouse button. Close, dry, no echo." },
  whoosh: { seconds: 0.8, influence: 0.6, text: "One short, soft, airy whoosh of a large paper card sliding quickly into place. Gentle, no impact." },
  typing: { seconds: 2, influence: 0.6, text: "Fast, light typing on a quiet laptop keyboard, an unbroken run of soft keystrokes. Close and dry." },
  toggle: { seconds: 0.5, influence: 0.7, text: "One small, bright, rounded pop of an interface switch being turned on. Short, clean, friendly." },
  press: { seconds: 0.6, influence: 0.7, text: "One deep, soft, satisfying press of a large rubber button: a low thump with a tiny click. Dry." },
  paper: { seconds: 0.9, influence: 0.6, text: "One sheet of thick drawing paper dropped flat onto a wooden desk: a soft slap and a short flutter of air. Close and dry." },
  dots: { seconds: 3, influence: 0.5, text: "A steady, dense patter of thousands of tiny ink dots landing on paper, like fine rain on a sheet or a quiet dot-matrix printer. Soft, granular, even. No voices, no music." },
  bell: { seconds: 1.6, influence: 0.6, text: "One clear, warm strike of a small brass desk bell, left to ring out. A single note." },
  turn: { seconds: 0.9, influence: 0.7, text: "One crisp turn of a comic book page: the paper lifts, flicks over and settles. Close and dry." },
  marker: { seconds: 1, influence: 0.6, text: "A felt-tip marker drawing one quick circle on paper in a single smooth stroke, a soft squeaky rub. Close and dry." },
  dissolve: { seconds: 1.5, influence: 0.5, text: "A soft shimmer of fine grains of sand scattering and blowing away, fading out to nothing. Airy and light, no impact." },
};

// Where each sound goes. `len` is how long it lasts in the film, `from` skips
// into the take, `rate` plays it faster and higher (1.5 is a fifth up), `peak`
// is its level before the whole mix is brought up, `pan` is -1 (left) to 1
// (right), `in` and `out` are fades. OpenAI's sheet is on the left, Google's
// on the right, so their sounds sit on those sides.
function places(cue, seconds) {
  const c = (id) => {
    if (!cue[id]) throw new Error(`cues.json has no "${id}": run capture.mjs again`);
    return cue[id];
  };
  const span = (id) => c(id).until - c(id).at;
  const L = -0.42, R = 0.42;
  return [
    { sound: "click", at: c("press-plus").at, len: 0.22, peak: -15, pan: 0.6 },
    { sound: "whoosh", at: c("open").at, len: 0.62, peak: -17, in: 0.03, out: 0.2 },
    { sound: "typing", at: c("type-title").at, len: span("type-title"), peak: -19, in: 0.01 },
    { sound: "typing", at: c("type-story").at, len: span("type-story"), from: 1, rate: 1.12, peak: -21, in: 0.01 },
    { sound: "toggle", at: c("press-both").at, len: 0.35, peak: -13, pan: -0.15 },
    { sound: "press", at: c("press-make").at, len: 0.45, peak: -10, pan: 0.25 },
    // the same card, played backwards, as the creator drops away
    { sound: "whoosh", at: c("close").at, len: 0.5, reverse: true, peak: -19, in: 0.15 },
    { sound: "paper", at: c("rise-openai").at, len: 0.7, peak: -14, pan: L, out: 0.15 },
    { sound: "paper", at: c("rise-google").at, len: 0.6, rate: 1.1, peak: -15, pan: R, out: 0.15 },
    { sound: "dots", at: c("draw-openai").at, len: span("draw-openai"), peak: -16, pan: L, in: 0.45, out: 0.3 },
    { sound: "dots", at: c("draw-google").at, len: span("draw-google"), rate: 1.18, peak: -16, pan: R, in: 0.45, out: 0.3 },
    // two notes a fifth apart: the second one finishes the first
    { sound: "bell", at: c("ready-google").at, len: 1.4, peak: -10, pan: R, out: 0.5 },
    { sound: "bell", at: c("ready-openai").at, len: 1, rate: 1.5, peak: -10, pan: L, out: 0.4 },
    { sound: "turn", at: c("turn-openai").at, len: 0.7, peak: -13, pan: L, out: 0.15 },
    { sound: "turn", at: c("turn-google").at, len: 0.65, rate: 1.08, peak: -13, pan: R, out: 0.15 },
    { sound: "marker", at: c("ring-openai").at, len: span("ring-openai"), peak: -15, pan: -0.3, in: 0.02, out: 0.1 },
    { sound: "marker", at: c("ring-google").at, len: span("ring-google"), rate: 1.1, peak: -15, pan: 0.3, in: 0.02, out: 0.1 },
    { sound: "dissolve", at: c("undraw").at, len: Math.min(1.4, seconds - c("undraw").at - 0.3), peak: -15, in: 0.15, out: 0.6 },
    { sound: "whoosh", at: c("home").at, len: 0.7, rate: 0.72, peak: -19, in: 0.05, out: 0.3 },
  ];
}
const BED_LEVEL = -31; // dB, average
const BED_SKIP = 0.25; // seconds dropped from the head of the take, where it may still be fading in

const raw = (id) => join(RAW, `${id}.mp3`);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function apiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  try {
    const m = readFileSync(join(ROOT, ".env.local"), "utf8").match(/^ELEVENLABS_API_KEY=(.*)$/m);
    return m ? m[1].trim().replace(/^["']|["']$/g, "") || null : null;
  } catch {
    return null;
  }
}

// ElevenLabs answers an error with {detail}: a string, {message}, or a list of {msg}.
function reason(body, key) {
  let text = body;
  try {
    const { detail } = JSON.parse(body);
    text = typeof detail === "string" ? detail : Array.isArray(detail) ? detail.map((d) => d.msg).join("; ") : detail?.message ?? body;
  } catch {}
  return String(text).split(key).join("[key]").slice(0, 300);
}

async function generate(id, key) {
  const s = SOUNDS[id];
  const body = { text: s.text, duration_seconds: s.seconds, prompt_influence: s.influence };
  if (typeof args.model === "string") body.model_id = args.model;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      await writeFile(raw(id), Buffer.from(await res.arrayBuffer()));
      return;
    }
    const why = reason(await res.text(), key);
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await sleep(2500 * attempt);
      continue;
    }
    throw new Error(`ElevenLabs answered ${res.status} for "${id}": ${why}`);
  }
}

function ffmpeg(argv) {
  return new Promise((ok, bad) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-nostdin", ...argv], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", bad);
    p.on("exit", (code) => (code === 0 ? ok(err) : bad(new Error(`ffmpeg stopped (${code}):\n${err.trim().split("\n").slice(-6).join("\n")}`))));
  });
}

// Peak and average level of a file after some filters, and how many samples came out.
async function measure(file, filters) {
  const err = await ffmpeg(["-i", file, "-af", `${filters},volumedetect`, "-f", "null", "-"]);
  const num = (re) => Number(err.match(re)?.[1] ?? NaN);
  return { n: num(/n_samples: (\d+)/) || 0, max: num(/max_volume: (-?[\d.]+) dB/), mean: num(/mean_volume: (-?[\d.]+) dB/) };
}

const MONO = `aformat=sample_fmts=fltp:channel_layouts=mono,aresample=${RATE}`;
const STEREO = `aformat=sample_fmts=fltp:channel_layouts=stereo,aresample=${RATE}`;

// One placed sound, from the take to the piece that goes in the mix: the quiet
// before it starts is cut (so it lands on its cue), then length, direction,
// pitch and fades. The fade out is a fade in on the reversed sound, which
// needs no length.
function chain(p, floor) {
  const rate = p.rate ?? 1, from = p.from ?? 0;
  const f = [MONO];
  if (floor != null) f.push(`silenceremove=start_periods=1:start_threshold=${floor.toFixed(1)}dB:start_silence=0.003:detection=peak`);
  f.push(`atrim=start=${from}:end=${(from + p.len * rate).toFixed(4)}`, "asetpts=N/SR/TB");
  if (p.reverse) f.push("areverse");
  if (rate !== 1) f.push(`asetrate=${Math.round(RATE * rate)}`, `aresample=${RATE}`, "asetpts=N/SR/TB");
  f.push(`afade=t=in:d=${p.in ?? 0.004}`, "areverse", `afade=t=in:d=${p.out ?? 0.06}`, "areverse");
  return f.join(",");
}

// Equal power: a sound in the middle keeps its level in both ears.
const pan = (x) => [Math.cos(((x + 1) * Math.PI) / 4) * Math.SQRT2, Math.sin(((x + 1) * Math.PI) / 4) * Math.SQRT2].map((g) => g.toFixed(4));

async function mix(cues, seconds) {
  const list = places(Object.fromEntries(cues.map((c) => [c.id, c])), seconds);
  const missing = [...new Set(["bed", ...list.map((p) => p.sound)])].filter((id) => !existsSync(raw(id)));
  if (missing.length) throw new Error(`not in sound/raw yet: ${missing.join(", ")}`);

  // The bed has to run round the loop with no join. The take is longer than the
  // film; what comes after the film's length is faded in over the start while
  // the start fades up, so the last sample runs straight into the first.
  const bed = await measure(raw("bed"), STEREO);
  const have = bed.n / 2 / RATE;
  const cross = Math.min(1.5, have - BED_SKIP - seconds - 0.05);
  if (!(cross >= 0.3)) throw new Error(`the bed is ${have.toFixed(1)} s and has to be ${(seconds + BED_SKIP + 0.35).toFixed(1)} s or more: run with --fresh bed`);
  const a = BED_SKIP, b = BED_SKIP + seconds;
  const graph = [
    `[0:a]${STEREO},asplit[bh][bt]`,
    `[bh]atrim=${a}:${b},asetpts=N/SR/TB,afade=t=in:d=${cross.toFixed(3)}:curve=qsin[bh2]`,
    `[bt]atrim=${b}:${(b + cross).toFixed(3)},asetpts=N/SR/TB,afade=t=out:d=${cross.toFixed(3)}:curve=qsin[bt2]`,
    `[bh2][bt2]amix=inputs=2:normalize=0:duration=first,volume=${(BED_LEVEL - bed.mean).toFixed(2)}dB[m0]`,
  ];

  const floors = {};
  const rows = [];
  for (const [i, p] of list.entries()) {
    // "quiet" is 34 dB under the take's own peak, wherever ElevenLabs set its level
    floors[p.sound] ??= (await measure(raw(p.sound), MONO)).max - 34;
    let steps = chain(p, floors[p.sound]);
    let got = await measure(raw(p.sound), steps);
    if (!got.n) {
      steps = chain(p, null);
      got = await measure(raw(p.sound), steps);
    }
    if (!got.n || !Number.isFinite(got.max)) throw new Error(`"${p.sound}" came out empty: run with --fresh ${p.sound}`);
    const length = got.n / RATE;
    if (p.at + length > seconds) throw new Error(`"${p.sound}" at ${p.at.toFixed(2)} s would run past the end of the film and be cut at the join`);
    const [l, r] = pan(p.pan ?? 0);
    graph.push(`[${i + 1}:a]${steps},volume=${(p.peak - got.max).toFixed(2)}dB,pan=stereo|c0=${l}*c0|c1=${r}*c0,adelay=${Math.round(p.at * RATE)}S:all=1[m${i + 1}]`);
    rows.push(`  ${p.at.toFixed(2).padStart(5)} s  ${p.sound.padEnd(9)} ${length.toFixed(2)} s  ${String(p.peak).padStart(4)} dB${p.pan ? `  ${p.pan < 0 ? "left" : "right"}` : ""}${p.reverse ? "  backwards" : ""}${p.rate ? `  x${p.rate}` : ""}`);
  }
  const sum = `${list.map((_, i) => `[m${i}]`).join("")}[m${list.length}]amix=inputs=${list.length + 1}:normalize=0:duration=first`;
  const inputs = [raw("bed"), ...list.map((p) => raw(p.sound))].flatMap((f) => ["-i", f]);

  // First pass: how loud the mix is. Second pass: bring it to the level feeds
  // expect, with a limiter that only ever touches the loudest hits (never by
  // more than 6 dB, and never near the join, where only the bed is sounding).
  const heard = await ffmpeg([...inputs, "-filter_complex", `${graph.join(";")};${sum},ebur128=peak=true[o]`, "-map", "[o]", "-f", "null", "-"]);
  const last = (re) => Number([...heard.matchAll(re)].pop()?.[1] ?? NaN);
  const loud = last(/\bI:\s+(-?[\d.]+) LUFS/g), peak = last(/\bPeak:\s+(-?[\d.]+) dBFS/g);
  if (!Number.isFinite(loud) || !Number.isFinite(peak)) throw new Error("could not measure the mix");
  const gain = Math.min(LOUDNESS - loud, CEILING - peak + 6);
  const limit = 10 ** (CEILING / 20);
  await mkdir(dirname(MIX), { recursive: true });
  await ffmpeg([
    "-y", ...inputs,
    "-filter_complex", `${graph.join(";")};${sum},volume=${gain.toFixed(2)}dB,alimiter=limit=${limit.toFixed(4)}:level=false:attack=3:release=80:latency=true[o]`,
    "-map", "[o]", "-ar", String(RATE), "-ac", "2", "-c:a", "pcm_s16le", MIX,
  ]);
  const out = await measure(MIX, STEREO);
  if (out.n !== Math.round(seconds * RATE) * 2) throw new Error(`the mix is ${(out.n / 2 / RATE).toFixed(4)} s, not ${seconds}`);

  console.log(`\nbed under all of it, ${BED_LEVEL} dB, joined over ${cross.toFixed(2)} s`);
  console.log(rows.join("\n"));
  console.log(`\n${MIX}\n${seconds} s, ${RATE / 1000} kHz stereo, ${(loud + gain).toFixed(1)} LUFS before the limiter, peak ${out.max.toFixed(1)} dB`);
}

async function onFilm(seconds) {
  if (!FILM) return;
  if (!existsSync(FILM)) {
    console.log(`\nno film at ${FILM} yet: run capture.mjs and it will pick the sound up`);
    return;
  }
  const tmp = FILM.replace(/\.mp4$/, ".with-sound.mp4");
  await ffmpeg([
    "-y", "-i", FILM, "-i", MIX, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
    "-c:a", "aac", "-b:a", "256k", "-ar", String(RATE), "-ac", "2", "-t", String(seconds), "-movflags", "+faststart", tmp,
  ]);
  await rename(tmp, FILM);
  console.log(`\nsound is on the film: ${FILM}`);
}

const total = Object.values(SOUNDS).reduce((sum, s) => sum + s.seconds, 0);
if (args.list) {
  for (const [id, s] of Object.entries(SOUNDS)) {
    console.log(`${id.padEnd(9)} ${String(s.seconds).padStart(4)} s  ${String(Math.round(s.seconds * CREDITS_PER_SECOND)).padStart(4)} credits  ${existsSync(raw(id)) ? "made" : "to make"}\n          ${s.text}`);
  }
  console.log(`\n${total.toFixed(1)} s in all, about ${Math.round(total * CREDITS_PER_SECOND)} ElevenLabs credits`);
  process.exit(0);
}

try {
  const cuesFile = join(HERE, "cues.json");
  if (!existsSync(cuesFile)) throw new Error("no cues.json: run capture.mjs first");
  const { seconds, cues } = JSON.parse(readFileSync(cuesFile, "utf8"));

  if (!args.mix) {
    const fresh = args.fresh === "all" ? Object.keys(SOUNDS) : typeof args.fresh === "string" ? args.fresh.split(",") : [];
    const unknown = fresh.filter((id) => !SOUNDS[id]);
    if (unknown.length) throw new Error(`no such sound: ${unknown.join(", ")} (there are ${Object.keys(SOUNDS).join(", ")})`);
    const todo = Object.keys(SOUNDS).filter((id) => fresh.includes(id) || !existsSync(raw(id)));
    if (todo.length) {
      const key = apiKey();
      if (!key) throw new Error("no ELEVENLABS_API_KEY in the environment or in .env.local, so no sounds can be made");
      await mkdir(RAW, { recursive: true });
      const cost = todo.reduce((sum, id) => sum + SOUNDS[id].seconds, 0) * CREDITS_PER_SECOND;
      console.log(`making ${todo.length} sound${todo.length > 1 ? "s" : ""} with ElevenLabs, about ${Math.round(cost)} credits`);
      for (const id of todo) {
        process.stdout.write(`  ${id} `);
        await generate(id, key);
        console.log("done");
      }
    }
  }
  await mix(cues, seconds);
  await onFilm(seconds);
} catch (e) {
  await rm(FILM?.replace(/\.mp4$/, ".with-sound.mp4") ?? "", { force: true }).catch(() => {});
  console.error(`\n${e.message}`);
  process.exit(1);
}
