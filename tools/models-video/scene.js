// "One story, two models": a 15-second loop for X, as a page whose every pixel
// is a function of the clock. capture.mjs calls window.renderAt(t) for each
// frame and photographs it; sound.mjs reads window.CUES to put a sound under
// each thing that happens.
//
// Story: three people share the wall. One presses +, types a title, chooses
// Both and presses Make. Two sheets come up side by side and draw themselves in
// halftone dots, one by OpenAI and one by Google, from the same story. The
// other two turn the pages and each rings the same panel in their copy. The
// pages go back to dots, the wall is as it was, and the film comes round.

const T = 15; // seconds; t = T looks exactly like t = 0
window.FILM_SECONDS = T;

// ---- small tools ---------------------------------------------------------------

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const settle = (k) => 1 - Math.pow(1 - k, 5); // arrives fast, comes to rest slowly
const jerk = (k) => k * k * k * (10 + k * (-15 + 6 * k)); // minimum-jerk: how a hand moves a mouse
const bump = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x));

function hash(a, b) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function mixHex(a, b, k) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(lerp(v, pb[i], k))).join(",")})`;
}

/** Hermite through keys [t, ...values]; keys stop unless marked `pass`. */
function track(keys, t, logIdx = -1) {
  const vals = (k) => k.slice(1).filter((v) => typeof v === "number");
  if (t <= keys[0][0]) return vals(keys[0]);
  const last = keys[keys.length - 1];
  if (t >= last[0]) return vals(last);
  let i = 0;
  while (keys[i + 1][0] < t) i++;
  const k0 = keys[i], k1 = keys[i + 1];
  const t0 = k0[0], t1 = k1[0], dt = t1 - t0;
  const u = (t - t0) / dt;
  const conv = (v, j) => (j === logIdx ? Math.log(v) : v);
  const p0 = vals(k0).map(conv), p1 = vals(k1).map(conv);
  const tangent = (j) => {
    const k = keys[j];
    if (k.at(-1) !== "pass" || j === 0 || j === keys.length - 1) return p0.map(() => 0);
    const a = vals(keys[j - 1]).map(conv), b = vals(keys[j + 1]).map(conv);
    return a.map((v, n) => (b[n] - v) / (keys[j + 1][0] - keys[j - 1][0]));
  };
  const m0 = tangent(i), m1 = tangent(i + 1);
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
  return p0.map((v, n) => {
    const r = h00 * v + h10 * dt * m0[n] + h01 * p1[n] + h11 * dt * m1[n];
    return n === logIdx ? Math.exp(r) : r;
  });
}

/** A cursor's path: [t, x, y, bend?]; between keys it glides on a gentle arc. */
function glide(keys, t) {
  if (t <= keys[0][0]) return [keys[0][1], keys[0][2]];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b[0]) {
      if (typeof b[1] === "function") return b[1](seg(t, a[0], b[0]));
      const ax = typeof a[1] === "function" ? a[1](1)[0] : a[1];
      const ay = typeof a[1] === "function" ? a[1](1)[1] : a[2];
      const k = jerk(seg(t, a[0], b[0]));
      const dx = b[1] - ax, dy = b[2] - ay;
      const bend = (b[3] ?? 0.12) * Math.sin(Math.PI * k);
      return [ax + dx * k - dy * bend, ay + dy * k + dx * bend];
    }
  }
  const z = keys[keys.length - 1];
  return typeof z[1] === "function" ? z[1](1) : [z[1], z[2]];
}

// ---- when things happen ----------------------------------------------------------

const S = 1.3; // the creator is shown this much larger than on the site, to read on a phone
const PLUS_AT = 1.12;
const OPEN = [1.16, 1.82];
const TITLE = "The Last Lighthouse";
const STORY = "A keeper raises a newborn storm cloud like a stray kitten.";
const TYPE_FROM = 1.98;
const BOTH_AT = 4.2;
const MAKE_AT = 5.04;
const CLOSE = [5.14, 5.68];
const TURN = 0.62; // how long a page takes to come in over the last
const HEAD_OUT = [1.2, 1.75], HEAD_IN = [13.3, 14.15];

function keyTimes(text, from, each, wobble, seed) {
  const out = [];
  let at = from;
  for (let i = 0; i < text.length; i++) {
    out.push(at);
    at += each + wobble * hash(i, seed) + (text[i] === " " ? each * 0.5 : 0);
  }
  return out;
}
const TITLE_KEYS = keyTimes(TITLE, TYPE_FROM, 0.04, 0.024, 404);
const TITLE_END = TITLE_KEYS.at(-1);
const STORY_FROM = TITLE_END + 0.16;
const STORY_KEYS = keyTimes(STORY, STORY_FROM, 0.0085, 0.004, 505);
const STORY_END = STORY_KEYS.at(-1);

// Two places on the wall, one for each model. Page coordinates are 1920 x 1080.
const PW = 360, PH = 540; // a sheet on the wall
const IW = 1280, IH = 1920; // the canvas a sheet is drawn on
const PLACES = [
  {
    id: "openai", who: "OpenAI", model: "GPT Image 2.6 Sunburst", x: 1020, y: 258, tilt: -1.6,
    angle: 22, seed: 11, sweep: (u, v) => 0.3 * u + 0.7 * v,
    rise: [5.56, 6.1], draw: [6.22, 8.95], turn: 9.85, undraw: [12.78, 13.58],
    // the teacup panel on its page, as a share of the sheet: what Volt rings
    ring: { who: "volt", u: 0.545, v: 0.272, w: 0.44, h: 0.238, at: [10.62, 11.36], fade: [12.2, 12.6] },
  },
  {
    id: "google", who: "Google", model: "Nano Banana 3", x: 1440, y: 258, tilt: 1.6,
    angle: -22, seed: 29, sweep: (u, v) => 0.3 * (1 - u) + 0.7 * v,
    rise: [5.7, 6.24], draw: [6.06, 8.3], turn: 10.05, undraw: [12.9, 13.7],
    ring: { who: "gale", u: 0.552, v: 0.338, w: 0.432, h: 0.222, at: [10.82, 11.56], fade: [12.26, 12.66] },
  },
];
const PAIR = { x: 1410, y: 524 }; // the middle of the two, where the camera looks while they draw

function ringPoint(p, k) {
  const r = p.ring;
  const cx = p.x + (r.u + r.w / 2) * PW, cy = p.y + (r.v + r.h / 2) * PH;
  const rx = (r.w * PW) / 2 + 7, ry = (r.h * PH) / 2 + 6;
  const a = (-105 / 180) * Math.PI + k * Math.PI * 2 * 1.07;
  const wob = 1 + 0.03 * Math.sin(a * 3 + p.seed) + 0.02 * k;
  return [cx + Math.cos(a) * rx * wob, cy + Math.sin(a) * ry * wob];
}
const ringGo = (k) => jerk(k) * 0.4 + k * 0.6;

// What sound.mjs puts a sound under: the moment, and how long it lasts where that matters.
const [OA, GO] = PLACES;
window.CUES = [
  { id: "press-plus", at: PLUS_AT },
  { id: "open", at: OPEN[0] },
  { id: "type-title", at: TYPE_FROM, until: TITLE_END },
  { id: "type-story", at: STORY_FROM, until: STORY_END },
  { id: "press-both", at: BOTH_AT },
  { id: "press-make", at: MAKE_AT },
  { id: "close", at: CLOSE[0] },
  { id: "rise-openai", at: OA.rise[0] + 0.12 },
  { id: "rise-google", at: GO.rise[0] + 0.12 },
  { id: "draw-openai", at: OA.draw[0], until: OA.draw[1] },
  { id: "draw-google", at: GO.draw[0], until: GO.draw[1] },
  { id: "ready-google", at: GO.draw[1] },
  { id: "ready-openai", at: OA.draw[1] },
  { id: "turn-openai", at: OA.turn },
  { id: "turn-google", at: GO.turn },
  { id: "ring-openai", at: OA.ring.at[0], until: OA.ring.at[1] },
  { id: "ring-google", at: GO.ring.at[0], until: GO.ring.at[1] },
  { id: "undraw", at: OA.undraw[0], until: GO.undraw[1] },
  { id: "home", at: HEAD_IN[0] },
];

// ---- words in the creator ------------------------------------------------------

const ERAS = [
  ["Newsstand", ["#f2d21b", "#5f4aa8", "#c8372d"]],
  ["Golden Age", ["#d9392b", "#f0c43c", "#2f5aa6"]],
  ["Silver Age", ["#e8452c", "#2e78c4", "#f6d936"]],
  ["Bronze Age", ["#8a5a2b", "#c9722e", "#3f5d4f"]],
  ["Modern", ["#1f2a44", "#e06b3a", "#8fc1c9"]],
];
const HINT_ONE = "GPT Image 2.6 Sunburst. Pick Both to get one from each and compare.";
const HINT_BOTH = "Two comics are made at the same time from the same story: one by OpenAI, one by Google.";
const SUM_ONE = "A cover, 1 page, a back cover · Newsstand", SUM_MORE = " · 2 comics";
const MAKE_ONE = "Make comic", MAKE_TWO = "Make 2 comics", MAKE_GO = "Starting";

// ---- the halftone ----------------------------------------------------------------
// A page arrives as a screen of dots that grow until they close over the paper,
// swept across the sheet. Each model's screen is set at its own angle.

function dots(s, p, sweep, angle) {
  const m = s.mctx;
  m.clearRect(0, 0, IW, IH);
  const cell = 34, grow = 0.42;
  const a = (angle / 180) * Math.PI, cos = Math.cos(a), sin = Math.sin(a);
  const reach = Math.ceil(Math.hypot(IW, IH) / 2 / cell) + 1;
  m.fillStyle = "#000";
  m.beginPath();
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const x = IW / 2 + (i * cos - j * sin) * cell, y = IH / 2 + (i * sin + j * cos) * cell;
      if (x < -cell || x > IW + cell || y < -cell || y > IH + cell) continue;
      const order = clamp(0.9 * sweep(clamp(x / IW), clamp(y / IH)) + 0.1 * hash(i + 97, j + s.seed));
      const k = clamp((p * (1 + grow) - order) / grow);
      if (k <= 0) continue;
      const r = cell * 0.74 * easeOut(k); // 0.74 of a cell is past the half diagonal: the dots close
      m.moveTo(x + r, y);
      m.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  m.fill();
}

function layer(s, img, p, sweep, angle) {
  if (p <= 0) return;
  if (p >= 1) { s.ctx.drawImage(img, 0, 0, IW, IH); return; }
  dots(s, p, sweep, angle);
  const t = s.tctx;
  t.globalCompositeOperation = "source-over";
  t.clearRect(0, 0, IW, IH);
  t.drawImage(img, 0, 0, IW, IH);
  t.globalCompositeOperation = "destination-in";
  t.drawImage(s.mask, 0, 0);
  t.globalCompositeOperation = "source-over";
  s.ctx.drawImage(s.tmp, 0, 0);
}

// ---- building the page --------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const els = {};
const C = {}; // where things in the creator sit on the page, measured once it is laid out
let CAMERA = [];

function loadImage(src) {
  return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}
const canvasOf = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

const PEOPLE = [
  {
    id: "you", name: "You", ink: "#141414", text: "#fbfbf9", stroke: "#ffffff",
    clicks: [PLUS_AT, BOTH_AT, MAKE_AT],
    path: () => [
      [0, 770, 812], [0.3, 770, 812], [1.04, C.plus.x + 3, C.plus.y + 5, 0.16], [1.24, C.plus.x + 3, C.plus.y + 5],
      [1.95, C.title.l + 650, C.title.y + 74, -0.1], [3.5, C.title.l + 664, C.title.y + 82],
      [4.1, C.both.x + 5, C.both.y + 7, 0.12], [4.34, C.both.x + 5, C.both.y + 7],
      [4.95, C.make.x + 12, C.make.y + 5, -0.08], [5.2, C.make.x + 12, C.make.y + 5],
      [6.1, 1410, 648, 0.14], [6.7, 1410, 648], [7.4, 1236, 566, 0.1], [8.0, 1236, 566],
      [8.75, 1622, 520, -0.1], [9.35, 1622, 520], [10.1, 1410, 690, 0.1], [12.4, 1410, 694], [14.35, 770, 812, 0.12],
    ],
  },
  {
    id: "volt", name: "Volt", ink: "#ffd400", text: "#141414", icon: "assets/volt-rest.webp", stroke: "#ffffff",
    clicks: [OA.turn],
    path: () => {
      const start = ringPoint(OA, 0), at = OA.ring.at;
      return [
        [0, 1118, 930], [5.3, 1118, 930], [6.15, 1082, 742, 0.12], [9.3, 1082, 742],
        [OA.turn - 0.08, 1300, 600, -0.1], [OA.turn + 0.16, 1300, 600],
        [at[0], start[0], start[1], 0.14], [at[1], (k) => ringPoint(OA, ringGo(k))],
        [12.0, 1322, 606, 0.16], [12.5, 1322, 610], [13.1, 1150, 742, 0.1], [13.3, 1150, 742], [14.35, 1118, 930, -0.12],
      ];
    },
  },
  {
    id: "gale", name: "Gale", ink: "#00a4d6", text: "#ffffff", icon: "assets/gale-rest.webp", stroke: "#ffffff",
    clicks: [GO.turn],
    path: () => {
      const start = ringPoint(GO, 0), at = GO.ring.at;
      return [
        [0, 1716, 934], [5.5, 1716, 934], [6.35, 1738, 730, -0.12], [9.5, 1738, 730],
        [GO.turn - 0.08, 1716, 590, 0.1], [GO.turn + 0.16, 1716, 590],
        [at[0], start[0], start[1], -0.14], [at[1], (k) => ringPoint(GO, ringGo(k))],
        [12.15, 1752, 640, 0.16], [12.6, 1752, 644], [13.2, 1690, 742, -0.1], [13.4, 1690, 742], [14.35, 1716, 934, 0.12],
      ];
    },
  },
];

// loop-safe idle drift (whole cycles over T)
const W1 = (2 * Math.PI * 2) / T, W2 = (2 * Math.PI * 5) / T, W3 = (2 * Math.PI * 3) / T;
function drift(i, t) {
  const amp = i === 0 ? 0.7 : 1;
  return [amp * (2.4 * Math.sin(W1 * t + i * 1.7) + 0.9 * Math.sin(W2 * t + i)), amp * (2.0 * Math.cos(W3 * t + i * 2.3) + 0.7 * Math.sin(W2 * t + i * 0.4))];
}

/** Two lines of words in one place: the old one lifts away as the new one settles in. */
function swapper(el, centred = false) {
  el.classList.add("swap");
  el.innerHTML = "<span></span><span></span>";
  if (centred) for (const span of el.children) { span.style.right = "0"; span.style.textAlign = "center"; }
  return { a: el.children[0], b: el.children[1] };
}
function swap(s, steps, t, dur = 0.34) {
  let i = 0;
  while (i + 1 < steps.length && steps[i + 1][0] <= t) i++;
  const cur = steps[i][1], prev = i > 0 ? steps[i - 1][1] : cur;
  const k = i > 0 ? seg(t, steps[i][0], steps[i][0] + dur) : 1, e = settle(k);
  s.a.textContent = prev; s.b.textContent = cur;
  s.a.style.opacity = 1 - clamp(k * 1.8); s.a.style.transform = `translateY(${-5 * e}px)`;
  s.b.style.opacity = clamp((k - 0.2) / 0.8); s.b.style.transform = `translateY(${5 * (1 - e)}px)`;
}

function rectOf(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height };
}

async function build() {
  await Promise.all([
    document.fonts.load('400 15px "Geist Mono"'), document.fonts.load('500 13px "Geist"'), document.fonts.load('600 12px "Geist"'), document.fonts.load('400 40px "Anton"'),
  ]);
  Object.assign(els, {
    world: $("world"), stage: $("stage"), head: $("head"), sub: $("sub"), site: $("site"), plus: $("plus"), veil: $("veil"), composer: $("composer"),
    title: $("title"), story: $("story"), hint: $("hint"), summary: $("summary"), make: $("make"),
    openai: $("by-openai"), google: $("by-google"), both: $("by-both"), marks: $("marks"),
  });

  $("eras").innerHTML = ERAS.map(([name, sw], i) => `<div class="pill${i === 0 ? " on" : ""}"><span class="sw">${sw.map((c) => `<i style="background:${c}"></i>`).join("")}</span>${name}</div>`).join("");

  const holder = $("places");
  for (const p of PLACES) {
    const el = document.createElement("div");
    el.className = "place";
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`;
    el.innerHTML =
      `<div class="who anton">${p.who}</div><div class="model mono">${p.model}</div><div class="dash"></div>` +
      `<div class="sheet"><canvas width="${IW}" height="${IH}"></canvas></div><div class="state mono"><i class="dot"></i><span class="swap"></span></div>`;
    holder.append(el);
    p.imgs = await Promise.all(["cover", "page"].map((n) => loadImage(`assets/${p.id}-${n}.jpg`)));
    p.sheet = el.querySelector(".sheet"); p.dash = el.querySelector(".dash");
    p.ctx = el.querySelector("canvas").getContext("2d");
    p.dot = el.querySelector(".dot"); p.words = swapper(el.querySelector(".state .swap"));
    p.labels = [el.querySelector(".who"), el.querySelector(".model"), el.querySelector(".state")];
    p.mask = canvasOf(IW, IH); p.mctx = p.mask.getContext("2d");
    p.tmp = canvasOf(IW, IH); p.tctx = p.tmp.getContext("2d");
    p.last = "";
    const by = PEOPLE.find((q) => q.id === p.ring.who);
    // a ring is a line of the person's colour over a white one, so it reads on any picture
    p.casing = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    for (const [path, colour, width] of [[p.casing, "#ffffff", 5.2], [p.line, by.ink, 2.4]]) {
      path.setAttribute("fill", "none"); path.setAttribute("stroke", colour); path.setAttribute("stroke-width", width);
      path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round");
      els.marks.append(path);
    }
  }
  $("circle").remove();

  // Where the creator's parts sit when it is open and the camera is at rest.
  els.composer.style.transform = `translate(-50%, -50%) scale(${S})`;
  els.make.style.padding = "0 28px";
  const widthOf = (text) => { els.make.style.width = ""; els.make.textContent = text; return els.make.offsetWidth; };
  C.makeW = { one: widthOf(MAKE_ONE), go: widthOf(MAKE_GO), two: widthOf(MAKE_TWO) };
  els.make.style.width = `${C.makeW.two}px`;
  els.make.style.boxSizing = "border-box";
  els.make.style.padding = "0";
  els.makeWords = swapper(els.make, true);
  els.hintWords = swapper(els.hint);
  els.summary.innerHTML = `${SUM_ONE}<span></span>`;
  els.more = els.summary.querySelector("span");
  els.more.textContent = SUM_MORE;
  C.plus = rectOf(els.plus); C.title = rectOf(els.title); C.both = rectOf(els.both); C.make = rectOf(els.make);

  // [t, x, y, zoom]: the frame is centred on (x, y)
  CAMERA = [
    [0, 960, 540, 1], [1.15, 960, 540, 1],
    [1.98, 960, 546, 1.1],
    [3.4, 960, 546, 1.12],
    // the whole creator stays in the frame; the camera only leans toward what is being pressed
    [4.14, 928, 562, 1.3],
    [4.48, 928, 562, 1.31],
    [5.0, 994, 568, 1.3],
    [5.22, 994, 568, 1.3],
    [6.15, PAIR.x, PAIR.y, 1.5],
    [9.5, PAIR.x, PAIR.y, 1.56],
    [10.5, PAIR.x, 532, 1.9],
    [12.2, PAIR.x, 512, 2.12],
    [13.55, 960, 540, 1],
    [T, 960, 540, 1],
  ];

  const curs = $("cursors");
  for (const p of PEOPLE) {
    const el = document.createElement("div"); el.className = "cur";
    el.innerHTML =
      `<div class="ring" style="color:${p.ink}"></div>` +
      `<svg width="24" height="32" viewBox="0 0 24 32"><polygon points="4,3 4,25.5 9.6,20.4 13.4,29 17.3,27.3 13.6,18.9 21,18.9" fill="${p.ink}" stroke="${p.stroke}" stroke-width="1.5" stroke-linejoin="round"/></svg>` +
      `<div class="tag${p.icon ? "" : " bare"}" style="background:${p.ink};color:${p.text}">${p.icon ? `<img src="${p.icon}">` : ""}${p.name}</div>`;
    curs.append(el);
    p.el = el; p.ring = el.querySelector(".ring"); p.keys = p.path();
  }
  await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((ok) => (i.onload = i.onerror = ok)))));
}

// ---- one frame ----------------------------------------------------------------------

function renderWall(t) {
  // the headline leaves as the creator comes up and returns once the camera is wide again
  const lines = [[els.head, 0], [els.sub, 0.07], [els.site, 0.12]];
  for (const [el, late] of lines) {
    const out = ease(seg(t, HEAD_OUT[0] + late, HEAD_OUT[1] + late));
    const home = settle(seg(t, HEAD_IN[0] + late, HEAD_IN[1] + late));
    el.style.opacity = t < 8 ? 1 - out : home;
    el.style.transform = `translateY(${t < 8 ? -10 * out : 14 * (1 - home)}px)`;
  }
  els.plus.style.transform = `scale(${1 - 0.1 * bump(seg(t, PLUS_AT - 0.04, PLUS_AT + 0.2))})`;
}

function renderPlace(p, t, zoom) {
  const up = settle(seg(t, p.rise[0], p.rise[1])), down = ease(seg(t, p.undraw[1] - 0.12, p.undraw[1] + 0.42));
  const paper = clamp(seg(t, p.rise[0], p.rise[0] + 0.22)) * (1 - down);
  p.sheet.style.opacity = paper;
  p.sheet.style.transform = `translateY(${(1 - up) * 26 + down * 8}px) scale(${0.97 + 0.03 * up - 0.012 * down}) rotate(${(1 - up) * p.tilt}deg)`;
  p.dash.style.opacity = 1 - paper;

  // close in, the pages are the whole picture: their labels step back
  const near = 1 - ease(seg(zoom, 1.6, 1.82));
  for (const el of p.labels) el.style.opacity = near;
  swap(p.words, [
    [0, ""], [p.rise[0] + 0.05, "Writing the story"], [p.draw[0], "Drawing the cover"], [p.draw[1], "Ready"], [p.undraw[0] + 0.2, ""],
  ], t);
  const busy = t >= p.rise[0] + 0.05 && t < p.draw[1] + 0.2;
  p.dot.style.display = busy ? "block" : "none";
  p.dot.style.opacity = (0.3 + 0.7 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (t - p.draw[0]) * 1.4))) * (1 - seg(t, p.draw[1], p.draw[1] + 0.2));

  // what is on the sheet
  const k = seg(t, p.draw[0], p.draw[1]);
  const drawn = 0.5 * k + 0.5 * k * k * (3 - 2 * k);
  const undo = seg(t, p.undraw[0], p.undraw[1]);
  const fromRight = (u) => 1 - u; // a new page comes in from the right, like a turned one
  const stack = t < p.turn ? [[0, drawn, p.sweep]]
    : undo <= 0 ? [[0, 1], [1, ease(seg(t, p.turn, p.turn + TURN)), fromRight]]
    : [[1, 1 - ease(undo), p.sweep]];
  const key = stack.map(([i, q]) => `${i}:${q.toFixed(5)}`).join("|");
  if (key === p.last) return;
  p.last = key;
  p.ctx.clearRect(0, 0, IW, IH);
  for (const [i, q, sweep] of stack) layer(p, p.imgs[i], q, sweep ?? p.sweep, p.angle);
}

function renderRings(t) {
  for (const p of PLACES) {
    const r = p.ring;
    const k = ringGo(seg(t, r.at[0], r.at[1]));
    const pts = [];
    if (k > 0) for (let i = 0; i <= 96; i++) { const [x, y] = ringPoint(p, (i / 96) * k); pts.push(`${x.toFixed(2)},${y.toFixed(2)}`); }
    const d = pts.length ? `M${pts.join("L")}` : "";
    const alpha = 1 - ease(seg(t, r.fade[0], r.fade[1]));
    p.line.setAttribute("d", d); p.casing.setAttribute("d", d);
    p.line.style.opacity = alpha; p.casing.style.opacity = alpha * 0.9;
  }
}

function typed(text, keys, t) {
  let n = 0;
  while (n < keys.length && keys[n] <= t) n++;
  return text.slice(0, n);
}

function renderComposer(t) {
  const kin = settle(seg(t, OPEN[0], OPEN[1])), kout = ease(seg(t, CLOSE[0], CLOSE[1]));
  const open = clamp(seg(t, OPEN[0], OPEN[0] + 0.3)) * (1 - kout);
  const dim = ease(seg(t, OPEN[0], OPEN[0] + 0.45)) * (1 - kout);
  els.veil.style.opacity = dim;
  els.stage.style.filter = dim > 0.006 ? `blur(${(3 * dim).toFixed(3)}px)` : "none";
  els.composer.style.opacity = open;
  els.composer.style.visibility = open > 0 ? "visible" : "hidden";
  els.composer.style.transform = `translate(-50%, -50%) translateY(${(1 - kin) * 34 + kout * 22}px) scale(${S * (0.955 + 0.045 * kin) * (1 - 0.025 * kout)})`;

  // the title, then the story
  const title = typed(TITLE, TITLE_KEYS, t), story = typed(STORY, STORY_KEYS, t);
  const blink = (from) => Math.floor((t - from) * 1.9) % 2 === 0;
  const inTitle = t < STORY_FROM;
  const typing = (t >= TYPE_FROM - 0.05 && t <= TITLE_END + 0.2) || (t >= STORY_FROM && t <= STORY_END + 0.25);
  const caret = t < BOTH_AT && (typing || blink(inTitle ? OPEN[0] : STORY_END));
  const mark = `<span class="caret"></span>`;
  els.title.innerHTML = title
    ? title + (caret && inTitle ? mark : "")
    : (caret ? `<span class="caret" style="margin-left:0;margin-right:-2px"></span>` : "") + `<span class="ph">Title</span>`;
  els.story.innerHTML = (story || `<span class="ph">Tell the story. Who is in it, what happens, how it ends.</span>`) + (caret && !inTitle ? mark : "");

  // who draws it
  const both = ease(seg(t, BOTH_AT, BOTH_AT + 0.22));
  const pill = (el, on) => { el.style.borderColor = mixHex("#dcdcd7", "#141414", on); el.style.background = `rgb(255 255 255 / ${on})`; };
  pill(els.openai, 1 - both); pill(els.google, 0); pill(els.both, both);
  els.both.style.transform = `scale(${1 - 0.07 * bump(seg(t, BOTH_AT - 0.04, BOTH_AT + 0.2))})`;
  swap(els.hintWords, [[0, HINT_ONE], [BOTH_AT + 0.03, HINT_BOTH]], t, 0.4);
  const more = settle(seg(t, BOTH_AT + 0.1, BOTH_AT + 0.5));
  els.more.style.opacity = more;

  // the button that starts it
  const two = ease(seg(t, BOTH_AT + 0.04, BOTH_AT + 0.4)), go = ease(seg(t, MAKE_AT + 0.02, MAKE_AT + 0.32));
  swap(els.makeWords, [[0, MAKE_ONE], [BOTH_AT + 0.06, MAKE_TWO], [MAKE_AT + 0.04, MAKE_GO]], t, 0.32);
  els.make.style.width = `${lerp(lerp(C.makeW.one, C.makeW.two, two), C.makeW.go, go)}px`;
  els.make.style.opacity = lerp(0.35, 1, ease(seg(t, TYPE_FROM, TYPE_FROM + 0.25)));
  els.make.style.transform = `scale(${1 - 0.06 * bump(seg(t, MAKE_AT - 0.04, MAKE_AT + 0.2))})`;
}

function renderPeople(t, zoom) {
  // drawn a little larger than a real pointer, so a phone can follow them; they grow less than the page does
  const counter = 1.4 * Math.pow(zoom, -0.6);
  PEOPLE.forEach((p, i) => {
    const [x0, y0] = glide(p.keys, t);
    const [dx, dy] = drift(i, t);
    let press = 1, ring = null;
    for (const c of p.clicks) {
      press -= 0.13 * bump(seg(t, c - 0.04, c + 0.14));
      if (t >= c && t < c + 0.55) ring = seg(t, c, c + 0.55);
    }
    p.el.style.transform = `translate(${x0 + dx}px, ${y0 + dy}px) scale(${counter * press})`;
    if (ring !== null) {
      p.ring.style.opacity = 0.34 * (1 - ring);
      p.ring.style.transform = `scale(${0.35 + 1.05 * ease(ring)})`;
    } else p.ring.style.opacity = 0;
  });
}

window.renderAt = function renderAt(t) {
  t = ((t % T) + T) % T;
  const [cx, cy, zoom] = track(CAMERA, t, 2);
  els.world.style.transform = `translate(960px, 540px) scale(${zoom}) translate(${-cx}px, ${-cy}px)`;
  renderWall(t);
  for (const p of PLACES) renderPlace(p, t, zoom);
  renderRings(t);
  renderComposer(t);
  renderPeople(t, zoom);
  return new Promise((ok) => requestAnimationFrame(() => ok(t)));
};

window.ready = build().then(() => window.renderAt(0));
