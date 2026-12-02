// The promo film, as a page whose every pixel is a function of the clock.
// capture.mjs calls window.renderAt(t) for each frame and photographs it.
//
// Story: three people share the page. One types an idea, the comic draws itself
// out of blocks, page by page; another circles a panel and redraws it; the first
// adds a page. The camera pulls back to the whole book, which melts away, and the
// film loops.

const T = 27; // seconds; t = T looks exactly like t = 0
window.FILM_SECONDS = T;

// ---- small tools ---------------------------------------------------------------

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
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

let NOW = 0;
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=/";

/** Text that scrambles from one string into another as k goes 0 → 1. */
function decode(from, to, k, seed, glyphs) {
  if (k <= 0) return from;
  if (k >= 1) return to;
  const n = Math.max(from.length, to.length);
  const tick = Math.floor(NOW * 24);
  let out = "";
  for (let i = 0; i < n; i++) {
    const ks = hash(i, seed) * 0.55;
    const ke = ks + 0.25 + 0.2 * hash(i, seed + 1);
    const a = from[i] ?? " ", b = to[i] ?? " ";
    if (k < ks) out += a;
    else if (k >= ke) out += b;
    else if (a === " " && b === " ") out += " ";
    else out += glyphs[Math.floor(hash(i * 7 + seed, tick) * glyphs.length)];
  }
  return out.replace(/\s+$/, "");
}

/** A line of text that changes at set moments, scrambling between values. */
function textAt(steps, t, seed, glyphs, dur = 0.4) {
  let prev = steps[0][1], cur = steps[0][1], at = -1, idx = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i][0] <= t) { prev = i > 0 ? steps[i - 1][1] : steps[0][1]; cur = steps[i][1]; at = steps[i][0]; idx = i; }
  }
  if (at < 0) return steps[0][1];
  return decode(prev, cur, seg(t, at, at + dur), seed + idx * 17, glyphs);
}

// ---- keyframed motion ------------------------------------------------------------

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

// ---- the page's layout (page coordinates: 1600 x 908) ------------------------

const PAGE_X = 160, PAGE_Y = 112; // where the page sits in the world
const SHEET_W = 200, SHEET_H = 300, GAP = 18, ROW_TOP = 306;
const CAPTION_Y = ROW_TOP - 88, STATUS_Y = CAPTION_Y + 4;
const BIG = { x: 820, y: 154, w: 400, h: 600 };

function rowLeft(n) { return 800 - (n * SHEET_W + (n - 1) * GAP) / 2; }
function slot(n, i) { return { x: rowLeft(n) + i * (SHEET_W + GAP), y: ROW_TOP, w: SHEET_W, h: SHEET_H }; }
const mixRect = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) });

const SHEETS = [
  { id: "cover", file: "cover", lab: "COVER", six: 0, seven: 0, draw: [9.25, 1.6] },
  { id: "p1", file: "page-01", lab: "1", six: 1, seven: 1, draw: [11.4, 1.15] },
  { id: "p2", file: "page-02", lab: "2", six: 2, seven: 2, draw: [12.1, 1.15] },
  { id: "p3", file: "page-03", lab: "3", six: 3, seven: 3, draw: [12.8, 1.15] },
  { id: "p4", file: "page-04", lab: "4", six: 4, seven: 4, draw: [13.5, 1.15] },
  { id: "p5", file: "page-05", lab: "5", six: -1, seven: 5, draw: [20.35, 1.15] },
  { id: "back", file: "back", lab: "BACK", six: 5, seven: 6, draw: [14.2, 1.15] },
];
const REFLOW = [20.05, 20.7]; // the back cover steps aside for page 5
const OUT = 24.6; // the book melts away from here
const HOME = [OUT + 1.2, OUT + 2.1]; // the idea slides back into the empty field
const outStart = (s) => OUT + (6 - s.seven) * 0.1;

// the panel Gale circles and redraws (page 2, bottom right), in image pixels
const PANEL = { x: 492, y: 836, w: 520, h: 684 };
const panelOnPage = () => {
  const r = slot(6, 2);
  return { x: r.x + (PANEL.x / 1024) * r.w, y: r.y + (PANEL.y / 1536) * r.h, w: (PANEL.w / 1024) * r.w, h: (PANEL.h / 1536) * r.h };
};
const REDRAW_AT = [17.55, 1.2];

// ---- the camera ------------------------------------------------------------------
// [t, x, y, zoom] in page coordinates; the frame is centred on (x, y).

const CAMERA = [
  [0.0, 800, 428, 1.0],
  [2.4, 800, 428, 1.0],
  [4.5, 380, 432, 1.85],
  [7.9, 396, 434, 1.93],
  [8.35, 396, 434, 1.93],
  [10.3, 880, 450, 1.2],
  [11.0, 880, 450, 1.2],
  [12.0, 470, 446, 2.0, "pass"],
  [14.9, 1010, 446, 2.0],
  [16.3, 705, 461, 3.1],
  [18.9, 714, 463, 3.22],
  [19.75, 1100, 471, 1.75],
  [21.4, 1110, 466, 1.7],
  [22.8, 800, 428, 1.0],
  [T, 800, 428, 1.0],
];

// ---- words --------------------------------------------------------------------------

const IDEAS = ["a dog who runs a night bakery", "my grandmother's first flight", "the group chat, as a heist", "anything."];
const TYPED = "a potter going blind teaches his son to see";
const CLICK_FIELD = 4.45, TYPE_FROM = 4.62, MAKE_AT = 8.25;

const KEY_TIMES = (() => {
  const out = [];
  let at = TYPE_FROM;
  for (let i = 0; i < TYPED.length; i++) {
    out.push(at);
    const c = TYPED[i];
    at += 0.058 + 0.03 * hash(i, 404) + (c === " " ? 0.035 : 0) + (i === 18 ? 0.14 : 0);
  }
  return out;
})();
const TYPE_END = KEY_TIMES[KEY_TIMES.length - 1];

const STATUS = [
  [0, ""], [8.3, "WRITING THE STORY"], [9.2, "DRAWING THE COVER"], [11.4, "DRAWING PAGE 1 OF 4"], [12.1, "DRAWING PAGE 2 OF 4"],
  [12.8, "DRAWING PAGE 3 OF 4"], [13.5, "DRAWING PAGE 4 OF 4"], [14.2, "DRAWING THE BACK COVER"], [15.35, "READY"],
  [17.55, "GALE IS REDRAWING PAGE 2"], [18.8, "READY"], [20.05, "DRAWING PAGE 5"], [21.55, "READY"], [24.9, ""],
];
const CRUMB = [[0, ""], [10.95, " / SENSE OF SIGHT"], [25.0, ""]];
const PATH = [[0, ""], [10.95, "/c/sense-of-sight"], [25.0, ""]];

// ---- the people -----------------------------------------------------------------------

const circleCentre = () => { const p = panelOnPage(); return { x: p.x + p.w / 2, y: p.y + p.h / 2, rx: p.w / 2 + 11, ry: p.h / 2 + 9 }; };
function circlePoint(k) {
  const c = circleCentre();
  const a = (-100 / 180) * Math.PI + k * Math.PI * 2 * 1.07;
  const wob = 1 + 0.035 * Math.sin(a * 3 + 0.7) + 0.02 * k;
  return [c.x + Math.cos(a) * c.rx * wob, c.y + Math.sin(a) * c.ry * wob];
}
const CIRCLE_AT = [15.95, 16.95];

// floating buttons sit at a point (bottom-centre for redraw, top-centre for add) and shrink as the camera closes in
const pillScale = (zoom) => Math.pow(zoom, -0.5);
const REDRAW_PILL = () => { const c = circleCentre(); return { x: c.x, y: c.y - c.ry - 5 }; };
const ADD_PILL = () => { const r = slot(6, 5); return { x: r.x + r.w / 2, y: r.y + r.h + 44 }; };

const PEOPLE = [
  {
    id: "you", ink: "#141414", stroke: "#ffffff",
    clicks: [CLICK_FIELD, MAKE_AT, 19.95],
    path: () => {
      const add = ADD_PILL();
      return [
        [0, 1180, 700], [2.3, 1180, 700], [4.3, 238, 417, -0.1], [4.62, 238, 417], [7.7, 262, 447, 0.05],
        [8.12, 140, 459, 0.1], [8.5, 140, 459], [10.0, 640, 790, 0.12], [18.7, 640, 790],
        [19.82, add.x + 6, add.y + 10, -0.1], [20.25, add.x + 6, add.y + 10], [21.3, 1300, 800, 0.1], [23.4, 1300, 800], [26.4, 1180, 700, 0.14],
      ];
    },
  },
  {
    id: "volt", name: "Volt", ink: "#ffd400", text: "#141414", icon: "assets/volt-rest.webp", stroke: "#ffffff",
    clicks: [],
    path: () => [
      [0, 1350, 300], [1.0, 1350, 300], [3.0, 1240, 520, 0.18], [9.0, 1240, 520], [10.4, 1185, 690, -0.1],
      [11.2, 1185, 690], [11.9, 530, 580, 0.08], [12.1, 530, 580], [12.6, 742, 588, -0.06], [12.8, 742, 588], [13.3, 955, 576, 0.06],
      [13.5, 955, 576], [14.0, 1168, 588, -0.06], [14.2, 1168, 588], [14.7, 1388, 578, 0.06],
      [15.0, 1388, 578], [16.0, 985, 576, 0.1], [19.5, 985, 600], [20.4, 1252, 430, -0.12],
      [23.8, 1252, 430], [26.4, 1350, 300, 0.12],
    ],
  },
  {
    id: "gale", name: "Gale", ink: "#00a4d6", text: "#ffffff", icon: "assets/gale-rest.webp", stroke: "#ffffff",
    clicks: [17.5],
    path: () => {
      const start = circlePoint(0), pill = REDRAW_PILL();
      return [
        [0, 980, 180], [2.0, 980, 180], [3.6, 1080, 330, -0.15], [9.4, 1080, 330], [10.6, 862, 236, 0.1],
        [11.2, 862, 236], [12.2, 600, 276, -0.1], [12.4, 600, 276], [13.6, 880, 264, 0.08], [14.0, 880, 264],
        [14.9, 1180, 276, -0.06], [CIRCLE_AT[0], start[0], start[1], 0.14],
        [CIRCLE_AT[1], (k) => circlePoint(jerk(k) * 0.4 + k * 0.6)],
        [17.4, pill.x + 8, pill.y - 6, 0.15], [17.75, pill.x + 8, pill.y - 6], [18.9, 935, 612, -0.1],
        [19.3, 935, 588], [20.6, 900, 266, 0.1], [23.6, 900, 266], [26.4, 980, 180, -0.12],
      ];
    },
  },
];

// loop-safe idle drift (whole cycles over T)
const W1 = (2 * Math.PI * 3) / T, W2 = (2 * Math.PI * 7) / T, W3 = (2 * Math.PI * 5) / T;
function drift(i, t) {
  if (i === 0) return [0, 0];
  return [2.2 * Math.sin(W1 * t + i * 1.7) + 0.8 * Math.sin(W2 * t + i), 1.8 * Math.cos(W3 * t + i * 2.3) + 0.6 * Math.sin(W2 * t + i * 0.4)];
}

// ---- the mosaic ---------------------------------------------------------------------
// An image arrives as coarse blocks that pop onto the page, then splits into finer
// and finer blocks until it is sharp.

function shrinkTo(src, sw, sh, gw, gh) {
  let c = src, w = sw, h = sh;
  while (w / 2 >= gw * 1.5) {
    const n = document.createElement("canvas");
    n.width = Math.max(1, Math.round(w / 2)); n.height = Math.max(1, Math.round(h / 2));
    const x = n.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, w, h, 0, 0, n.width, n.height);
    c = n; w = n.width; h = n.height;
  }
  const out = document.createElement("canvas"); out.width = gw; out.height = gh;
  const x = out.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, w, h, 0, 0, gw, gh);
  return out;
}

function makeMosaic(src, sw, sh, grids, seed) {
  const levels = grids.map(([gw, gh]) => shrinkTo(src, sw, sh, gw, gh));
  const thr = grids.map(([gw, gh], li) => Float32Array.from({ length: gw * gh }, (_, i) => hash(i, seed * 131 + li * 7)));
  const masks = grids.map(([gw, gh]) => { const c = document.createElement("canvas"); c.width = gw; c.height = gh; return c; });
  const tmp = document.createElement("canvas"); tmp.width = sw; tmp.height = sh;
  return { src, sw, sh, grids, levels, thr, masks, tmp, tctx: tmp.getContext("2d") };
}

function maskAt(m, li, f) {
  const [gw, gh] = m.grids[li], c = m.masks[li], x = c.getContext("2d");
  const img = x.createImageData(gw, gh), th = m.thr[li];
  for (let i = 0; i < th.length; i++) img.data[i * 4 + 3] = th[i] < f ? 255 : 0;
  x.putImageData(img, 0, 0);
  return c;
}

function blocksOnto(ctx, m, img, li, f, dx, dy, smooth) {
  const tc = m.tctx;
  tc.globalCompositeOperation = "source-over";
  tc.clearRect(0, 0, m.sw, m.sh);
  tc.imageSmoothingEnabled = smooth;
  tc.drawImage(img, 0, 0, m.sw, m.sh);
  tc.globalCompositeOperation = "destination-in";
  tc.imageSmoothingEnabled = false;
  tc.drawImage(maskAt(m, li, f), 0, 0, m.sw, m.sh);
  tc.globalCompositeOperation = "source-over";
  ctx.drawImage(m.tmp, dx, dy);
}

const POP = 0.28; // share of the reveal spent popping blocks onto the blank sheet

function drawMosaic(ctx, m, p, dx = 0, dy = 0, pop = true) {
  if (p <= 0) return;
  if (p >= 1) { ctx.imageSmoothingEnabled = true; ctx.drawImage(m.src, dx, dy, m.sw, m.sh); return; }
  if (pop && p < POP) { blocksOnto(ctx, m, m.levels[0], 0, ease(p / POP) * 1.0001, dx, dy, false); return; }
  const n = m.levels.length;
  const q = (pop ? (p - POP) / (1 - POP) : p) * n;
  const i = Math.min(n - 1, Math.floor(q)), f = q - i;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(m.levels[i], dx, dy, m.sw, m.sh);
  const finer = i + 1 < n ? m.levels[i + 1] : m.src;
  blocksOnto(ctx, m, finer, i, f, dx, dy, i + 1 >= n);
}

// ---- building the page --------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const els = {};

function loadImage(src) {
  return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}

async function build() {
  await Promise.all([document.fonts.load('400 15px "Geist Mono"'), document.fonts.load('500 13px "Geist"'), document.fonts.load('600 12px "Geist"')]);
  const SHEET_GRIDS = [[8, 12], [16, 24], [32, 48], [64, 96], [128, 192]];
  const holder = $("sheets");
  for (const [n, s] of SHEETS.entries()) {
    const img = await loadImage(`assets/${s.file}.jpg`);
    const src = document.createElement("canvas"); src.width = 1024; src.height = 1536;
    src.getContext("2d").drawImage(img, 0, 0, 1024, 1536);
    s.mosaic = makeMosaic(src, 1024, 1536, SHEET_GRIDS, n + 3);
    const el = document.createElement("div"); el.className = "sheet";
    const shade = document.createElement("div"); shade.className = "shade";
    const canvas = document.createElement("canvas"); canvas.width = 1024; canvas.height = 1536;
    const lab = document.createElement("div"); lab.className = "lab tiny"; lab.textContent = s.lab;
    el.append(shade, canvas, lab); holder.append(el);
    Object.assign(s, { el, shade, canvas, ctx: canvas.getContext("2d"), lab, last: "" });
    if (s.id === "p2") {
      const crop = document.createElement("canvas"); crop.width = PANEL.w; crop.height = PANEL.h;
      crop.getContext("2d").drawImage(src, PANEL.x, PANEL.y, PANEL.w, PANEL.h, 0, 0, PANEL.w, PANEL.h);
      s.panel = makeMosaic(crop, PANEL.w, PANEL.h, [[6, 8], [12, 16], [24, 32], [48, 64], [96, 128]], 77);
    }
  }
  const curs = $("cursors");
  for (const p of PEOPLE) {
    const el = document.createElement("div"); el.className = "cur";
    el.innerHTML =
      `<div class="ring" style="color:${p.ink}"></div>` +
      `<svg width="24" height="32" viewBox="0 0 24 32"><polygon points="4,3 4,25.5 9.6,20.4 13.4,29 17.3,27.3 13.6,18.9 21,18.9" fill="${p.ink}" stroke="${p.stroke}" stroke-width="1.5" stroke-linejoin="round"/></svg>` +
      (p.name ? `<div class="tag" style="background:${p.ink};color:${p.text}"><img src="${p.icon}">${p.name}</div>` : "");
    curs.append(el);
    p.el = el; p.ring = el.querySelector(".ring"); p.keys = p.path();
  }
  await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((ok) => (i.onload = i.onerror = ok)))));
  Object.assign(els, {
    bg: $("bg"), world: $("world"), url: $("url"), crumb: $("crumb"), prompt: $("prompt"), plabel: $("plabel"), ptext: $("ptext"),
    make: $("make"), status: $("status"), redraw: $("redraw"), addpage: $("addpage"), circle: $("circle"),
  });
}

// ---- one frame ----------------------------------------------------------------------

function sheetState(s, t) {
  const k7 = ease(seg(t, REFLOW[0], REFLOW[1]));
  let rect, alpha = 1;
  if (s.id === "cover") {
    rect = mixRect(BIG, mixRect(slot(6, 0), slot(7, 0), k7), ease(seg(t, 10.9, 11.6)));
  } else if (s.id === "p5") {
    rect = slot(7, 5); alpha = k7;
  } else {
    rect = mixRect(slot(6, s.six), slot(7, s.seven), k7);
  }
  const shown = s.id === "cover" ? seg(t, 10.9, 11.4) : s.id === "p5" ? k7 : seg(t, 10.95 + s.six * 0.06, 11.45 + s.six * 0.06);
  const gone = 1 - seg(t, OUT + 1.0, OUT + 1.5);
  const skeleton = Math.min(shown, gone) * alpha;
  const fwd = seg(t, s.draw[0], s.draw[0] + s.draw[1]);
  const back = 1 - seg(t, outStart(s), outStart(s) + 0.9);
  return { rect, skeleton, p: Math.min(fwd, back) };
}

function renderSheet(s, t) {
  const st = sheetState(s, t);
  const r = st.rect;
  const el = s.el.style;
  el.left = `${r.x}px`; el.top = `${r.y}px`; el.width = `${r.w}px`; el.height = `${r.h}px`;
  el.zIndex = s.id === "cover" ? 2 : 1;
  el.background = st.skeleton > 0 ? `rgba(250,250,249,${st.skeleton})` : "transparent";
  el.boxShadow = st.skeleton > 0 ? `inset 0 0 0 1px rgba(232,232,229,${st.skeleton})` : "none";
  s.lab.style.opacity = st.skeleton;
  s.shade.style.opacity = clamp(st.p * 1.6) * (s.id === "cover" && r.w > 260 ? 1.3 : 1);
  let u = 0;
  if (s.panel) u = seg(t, REDRAW_AT[0], REDRAW_AT[0] + REDRAW_AT[1]);
  const key = `${st.p.toFixed(5)}|${u.toFixed(5)}`;
  if (key === s.last) return;
  s.last = key;
  const ctx = s.ctx;
  ctx.clearRect(0, 0, 1024, 1536);
  drawMosaic(ctx, s.mosaic, st.p);
  if (s.panel && u > 0 && u < 1 && st.p >= 1) {
    const v = u < 0.3 ? 1 - ease(u / 0.3) : ease((u - 0.3) / 0.7);
    ctx.fillStyle = "#fff";
    ctx.fillRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h);
    drawMosaic(ctx, s.panel, Math.max(0.0001, v), PANEL.x, PANEL.y, false);
  }
}

function renderPrompt(t) {
  const k7 = ease(seg(t, REFLOW[0], REFLOW[1]));
  const up = ease(seg(t, 8.4, 9.5)), down = ease(seg(t, HOME[0], HOME[1]));
  const capX = lerp(rowLeft(6), rowLeft(7), k7);
  // up: the idea becomes the book's caption; down: it goes back to being the field
  const k = up * (1 - down);
  els.prompt.style.left = `${lerp(96, capX, k)}px`;
  els.prompt.style.top = `${lerp(380, CAPTION_Y - 25 * 0.8, k)}px`;
  els.prompt.style.transform = `scale(${lerp(1, 0.8, k)})`;

  const labelA = 1 - seg(t, 8.3, 8.7) + seg(t, HOME[0] + 0.4, HOME[1]);
  els.plabel.style.opacity = clamp(labelA);

  // the text in the field
  let text, color, caret = false;
  if (t < CLICK_FIELD) {
    const steps = [[0, IDEAS[0]], [0.9, IDEAS[1]], [2.0, IDEAS[2]], [3.1, IDEAS[3]]];
    text = textAt(steps, t, 11, LOWER, 0.45);
    color = "#b4b4b1";
  } else if (t < HOME[0]) {
    let n = 0;
    while (n < KEY_TIMES.length && KEY_TIMES[n] <= t) n++;
    text = TYPED.slice(0, n);
    const greyed = ease(seg(t, 8.4, 9.4));
    color = mixHex("#111111", "#8f8f8c", greyed);
    if (t < MAKE_AT) {
      const typing = t >= TYPE_FROM - 0.05 && t <= TYPE_END + 0.45;
      caret = typing || Math.floor((t - TYPE_END) * 1.9) % 2 === 1;
      if (t < TYPE_FROM) caret = Math.floor((t - CLICK_FIELD) * 1.9) % 2 === 0;
    }
  } else {
    const k = seg(t, HOME[0] + 0.15, HOME[1]);
    text = decode(TYPED, IDEAS[0], k, 23, LOWER);
    color = mixHex("#8f8f8c", "#b4b4b1", ease(seg(t, HOME[0], HOME[1])));
  }
  els.ptext.textContent = text;
  els.ptext.style.color = color;
  if (caret) { const c = document.createElement("span"); c.id = "caret"; els.ptext.append(c); }

  // the make button
  const enabled = seg(t, TYPE_FROM, TYPE_FROM + 0.25) * (1 - seg(t, HOME[0], HOME[0] + 0.3));
  const label = t < MAKE_AT ? "↵ MAKE" : decode("↵ MAKE", "MAKING", seg(t, MAKE_AT, MAKE_AT + 0.35), 5, UPPER);
  els.make.textContent = t >= OUT ? "↵ MAKE" : label;
  els.make.style.color = mixHex("#bdbdba", "#111111", enabled);
  els.make.style.borderColor = mixHex("#ececea", "#d9d9d6", enabled);
  const press = 1 - 0.06 * bump(seg(t, MAKE_AT - 0.03, MAKE_AT + 0.15));
  els.make.style.transform = `scale(${press})`;
  els.make.style.opacity = clamp(1 - seg(t, 8.7, 9.1) + seg(t, HOME[0] + 0.4, HOME[1]));
}

function renderChrome(t, zoom) {
  const k7 = ease(seg(t, REFLOW[0], REFLOW[1]));
  const path = textAt(PATH, t, 41, LOWER, 0.5);
  els.url.innerHTML = `comics.inchipala.com<b>${path}</b>`;
  els.crumb.textContent = textAt(CRUMB, t, 61, UPPER, 0.5);
  els.status.textContent = textAt(STATUS, t, 81, UPPER, 0.38);
  const right = lerp(rowLeft(6), rowLeft(7), k7);
  els.status.style.right = `${right}px`;
  els.status.style.top = `${STATUS_Y}px`;

  // Gale's circle and the redraw pill
  const pts = [];
  const c = seg(t, CIRCLE_AT[0], CIRCLE_AT[1]);
  const cc = jerk(c) * 0.4 + c * 0.6;
  if (c > 0) for (let i = 0; i <= 90; i++) { const [x, y] = circlePoint((i / 90) * cc); pts.push(`${x.toFixed(2)},${y.toFixed(2)}`); }
  els.circle.setAttribute("d", pts.length ? `M${pts.join("L")}` : "");
  els.circle.style.opacity = 1 - seg(t, 18.35, 18.85);
  const rp = REDRAW_PILL();
  const pop = seg(t, CIRCLE_AT[1] + 0.02, CIRCLE_AT[1] + 0.24);
  els.redraw.style.left = `${rp.x}px`; els.redraw.style.top = `${rp.y}px`;
  els.redraw.style.opacity = clamp(pop * 1.4) * (1 - seg(t, 18.0, 18.3));
  els.redraw.style.transform = `translate(-50%, -100%) scale(${pillScale(zoom) * (0.86 + 0.14 * ease(pop)) * (1 - 0.06 * bump(seg(t, 17.47, 17.65)))})`;
  els.redraw.textContent = decode("↻ REDRAW", "REDRAWING", seg(t, 17.5, 17.85), 9, UPPER);

  const ap = ADD_PILL();
  const appear = ease(seg(t, 19.2, 19.5));
  els.addpage.style.left = `${ap.x}px`; els.addpage.style.top = `${ap.y + 6 * (1 - appear)}px`;
  els.addpage.style.opacity = appear * (1 - seg(t, 20.1, 20.45));
  els.addpage.style.transform = `translate(-50%, 0) scale(${pillScale(zoom) * (1 - 0.06 * bump(seg(t, 19.92, 20.1)))})`;
}

function renderPeople(t, zoom) {
  const counter = Math.pow(zoom, -0.55);
  PEOPLE.forEach((p, i) => {
    const [x0, y0] = glide(p.keys, t);
    const [dx, dy] = drift(i, t);
    let press = 1;
    let ring = null;
    for (const c of p.clicks) {
      press -= 0.13 * bump(seg(t, c - 0.04, c + 0.14));
      if (t >= c && t < c + 0.55) ring = seg(t, c, c + 0.55);
    }
    p.el.style.transform = `translate(${x0 + dx}px, ${y0 + dy}px) scale(${counter * press})`;
    if (ring !== null) {
      p.ring.style.opacity = 0.32 * (1 - ring);
      p.ring.style.transform = `scale(${0.35 + 1.05 * ease(ring)})`;
    } else p.ring.style.opacity = 0;
  });
}

window.renderAt = function renderAt(t) {
  t = ((t % T) + T) % T;
  NOW = t;
  const [cx, cy, zoom] = track(CAMERA, t, 2);
  const wx = cx + PAGE_X, wy = cy + PAGE_Y;
  els.world.style.transform = `translate(960px, 540px) scale(${zoom}) translate(${-wx}px, ${-wy}px)`;
  const sway = 26 * Math.sin((2 * Math.PI * t) / T), lift = 12 * Math.sin((4 * Math.PI * t) / T + 1);
  els.bg.style.transform = `translate(${-(wx - 960) * 0.06 + sway}px, ${-(wy - 540) * 0.06 + lift}px) scale(${1.02 + (zoom - 1) * 0.035})`;
  for (const s of SHEETS) renderSheet(s, t);
  renderPrompt(t);
  renderChrome(t, zoom);
  renderPeople(t, zoom);
  return new Promise((ok) => requestAnimationFrame(() => ok(t)));
};

window.ready = build().then(() => window.renderAt(0));
