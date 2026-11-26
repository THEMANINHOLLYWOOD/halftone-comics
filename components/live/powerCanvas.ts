// Each hero's power, drawn live on one canvas over the page: what they leave
// behind as they move, what they do when they stop hard, and the shots they
// fire at controls and at other heroes. Every hero moves its own way:
//   Volt     a crackle of lightning along its path, sparks thrown off
//   Gale     contrails off its wingtips
//   Brick    heavy dust prints, and a THUD that cracks the ground on a stop
//   Gearhead a trail of pixels and a predicted path; it reads out where it stops
//   Hex      sparkles and runes shed behind it; a magic circle where it stops
//   Shade    smoke behind it (and it wears other cursors as disguises)
//   Splash   droplets flung off, ripples where it stops
//   Bloom    swings from vine to vine, latching on to controls overhead
//   Tether   swings on taut grapple lines, latching on to what is overhead
//   Thunderhead  sheds sparks and storm puffs; a stop calls lightning down
//   Sigil    amber sparks; a stop draws a ring of runes
//   Paragon  a teal cape streams behind it      Sovereign  a crimson one
//   Nocturne dark wisps                         Carapace  violet shell shards
//   Menagerie feathers at speed, paw prints when slow
//   Marshal  dust; a stop spins the cylinder (CLICK)
//   Inkwell  drips ink                          Kunai  leaves, and a double a step behind
// Positions are the cursor's tip, in CSS pixels.

import { glowOf, heroBy, type HeroId } from "@/lib/live/heroes";
import { hardStop, latchPoint } from "@/lib/live/powers";
import { ARROW } from "./cursorArt";

interface Pt {
  x: number;
  y: number;
  t: number;
}

interface Mover {
  hero: HeroId;
  pts: Pt[];
  speed: number;
  peak: number;
  acc: number;
  lastT: number;
  movedAt: number;
  landAt: number;
  dir: { x: number; y: number };
  anchor: { x: number; y: number } | null;
}

type PartKind = "spark" | "pixel" | "smoke" | "drop" | "dust" | "leaf" | "star" | "ring" | "crack" | "text" | "glyph" | "petal" | "shred" | "bolt";

interface Part {
  kind: PartKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
  edge?: string;
  text?: string;
  /** Gravity, px/ms². */
  g?: number;
  /** For rings: how squashed (1 round). */
  squash?: number;
}

interface Shot {
  hero: HeroId;
  from: { x: number; y: number };
  to: { x: number; y: number };
  born: number;
  ms: number;
  seed: number[];
}

const INK = "#141414";
/** From the tip to the arrow's tail, and to Gale's wingtips, at the 34px cursor. */
const TAIL = { x: 12, y: 26 };
const WING_L = { x: -12, y: 26 };
const WING_R = { x: 29, y: 21 };
/** How far a hero travels between the things it sheds. */
const STEP: Record<HeroId, number> = {
  volt: 16,
  gale: 40,
  brick: 64,
  gearhead: 11,
  hex: 9,
  shade: 10,
  splash: 13,
  bloom: 46,
  tether: 60,
  thunderhead: 18,
  sigil: 10,
  paragon: 80,
  sovereign: 80,
  nocturne: 12,
  carapace: 12,
  menagerie: 22,
  marshal: 48,
  inkwell: 16,
  kunai: 15,
};
/** The tip's offset inside a 34px cursor, and its scale from the 32-unit drawing grid. */
const TIP_PX = { x: 4.25, y: 3.19 };
const GRID_PX = 34 / 32;
const ARROW_PATH = typeof Path2D === "undefined" ? null : new Path2D(ARROW);
const HOLD_MS = 280;
const TAU = Math.PI * 2;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class PowerCanvas {
  private ctx: CanvasRenderingContext2D | null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private movers = new Map<string, Mover>();
  private parts: Part[] = [];
  private shots: Shot[] = [];
  private aimAt: { hero: HeroId; from: { x: number; y: number }; to: { x: number; y: number }; since: number } | null = null;
  private dirty = true;

  constructor(
    private canvas: HTMLCanvasElement,
    /** Centres of the controls on the page, for vines to latch on to. */
    private anchors: () => { x: number; y: number }[],
  ) {
    this.ctx = canvas.getContext("2d");
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.dirty = true;
  }

  /**
   * Where a hero is this frame. `live` heroes leave their trail; returns true on
   * a hard stop (a landing), which the caller may want to feel too.
   */
  move(id: string, hero: HeroId, x: number, y: number, t: number, live: boolean): boolean {
    let m = this.movers.get(id);
    if (!m) {
      m = { hero, pts: [], speed: 0, peak: 0, acc: 0, lastT: t, movedAt: 0, landAt: 0, dir: { x: 1, y: 0 }, anchor: null };
      this.movers.set(id, m);
    }
    m.hero = hero;
    const last = m.pts[m.pts.length - 1];
    const dt = Math.max(1, t - m.lastT);
    m.lastT = t;
    const d = last ? Math.hypot(x - last.x, y - last.y) : 0;
    const inst = d / dt;
    // Speed follows quickly; the top speed is remembered for a while, so a sudden stop can be told from easing off.
    m.speed += (inst - m.speed) * (1 - Math.exp(-dt / 30));
    m.peak = Math.max(m.peak * Math.exp(-dt / 600), m.speed);
    if (!last || d > 0.5) m.pts.push({ x, y, t });
    else last.t = Math.max(last.t, t - 1);
    while (m.pts.length > 2 && t - m.pts[0].t > 700) m.pts.shift();
    if (d > 0.5) {
      m.movedAt = t;
      m.dir = { x: (x - last!.x) / d, y: (y - last!.y) / d };
    }
    if (!live) {
      m.anchor = null;
      return false;
    }
    m.acc += d;
    const step = STEP[hero];
    while (m.acc >= step) {
      m.acc -= step;
      this.shed(m, x, y, t);
    }
    if (hero === "bloom" || hero === "tether") this.swing(m, x, y, t);
    if (hardStop(m.peak, m.speed) && t - m.landAt > 700) {
      m.landAt = t;
      m.peak = 0;
      this.land(hero, x, y, t);
      return true;
    }
    return false;
  }

  forget(id: string) {
    this.movers.delete(id);
  }

  /** The faint line from a hero to what a tap would shoot at (or none). */
  aim(hero: HeroId, from: { x: number; y: number }, to: { x: number; y: number } | null, t: number) {
    if (!to) {
      if (this.aimAt) this.dirty = true;
      this.aimAt = null;
      return;
    }
    const same = this.aimAt && Math.hypot(this.aimAt.to.x - to.x, this.aimAt.to.y - to.y) < 2;
    this.aimAt = { hero, from, to, since: same ? this.aimAt!.since : t };
  }

  /** Fire a hero's shot from one point to another; it lands after `ms`. */
  shoot(hero: HeroId, from: { x: number; y: number }, to: { x: number; y: number }, ms: number, t: number) {
    this.shots.push({ hero, from: { ...from }, to: { ...to }, born: t, ms, seed: Array.from({ length: 9 }, () => Math.random() * 2 - 1) });
  }

  /** A puff of a hero's power at a point (a disguise changing, say). */
  puff(hero: HeroId, x: number, y: number, t: number) {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      this.add({ kind: "smoke", x: x + 10, y: y + 14, vx: Math.cos(a) * 0.06, vy: Math.sin(a) * 0.06, born: t, life: 420, size: rand(4, 7), rot: 0, vr: 0, color: INK, edge: hero === "shade" ? "#e4007c" : glowOf(heroBy(hero)) });
    }
  }

  /** Bits of torn plastic (and tape) flung off where a bag is tearing. */
  shred(x: number, y: number, count: number, t: number, tape = false) {
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      this.add({
        kind: "shred",
        x: x + rand(-3, 3),
        y: y + rand(-3, 3),
        vx: side * rand(0.06, 0.24),
        vy: -rand(0.02, 0.16),
        born: t,
        life: rand(520, 900),
        size: rand(2.4, 5.2),
        rot: rand(0, TAU),
        vr: rand(-0.012, 0.012),
        color: tape && i % 3 === 0 ? "#f3e7b0" : "#ffffff",
        g: 0.0007,
      });
    }
  }

  private add(p: Part) {
    if (this.parts.length > 420) this.parts.shift();
    this.parts.push(p);
  }

  /** What a hero leaves behind as it travels. */
  private shed(m: Mover, x: number, y: number, t: number) {
    const tx = x + TAIL.x;
    const ty = y + TAIL.y;
    const back = { x: -m.dir.x, y: -m.dir.y };
    switch (m.hero) {
      case "volt":
        for (let i = 0; i < 2; i++) {
          const a = Math.atan2(back.y, back.x) + rand(-1.2, 1.2);
          this.add({ kind: "spark", x: x + rand(2, 12), y: y + rand(4, 22), vx: Math.cos(a) * rand(0.15, 0.4), vy: Math.sin(a) * rand(0.15, 0.4), born: t, life: rand(160, 260), size: rand(4, 8), rot: a, vr: 0, color: "#ffd400" });
        }
        break;
      case "gale":
        this.add({ kind: "ring", x: tx, y: ty, vx: back.x * 0.05, vy: back.y * 0.05, born: t, life: 380, size: 5, rot: Math.atan2(m.dir.y, m.dir.x), vr: 0, color: "#9be7ff", squash: 0.4 });
        break;
      case "brick":
        this.add({ kind: "dust", x: tx + rand(-3, 3), y: ty + rand(-2, 3), vx: back.x * 0.03, vy: -0.02, born: t, life: 560, size: rand(4, 7), rot: 0, vr: 0, color: "#cfc9bc", edge: INK });
        break;
      case "gearhead":
        this.add({ kind: "pixel", x: tx + rand(-5, 5), y: ty + rand(-5, 5), vx: 0, vy: 0, born: t, life: rand(380, 620), size: rand(2.2, 4), rot: 0, vr: 0, color: Math.random() < 0.7 ? "#00a4d6" : "#6a6a65" });
        break;
      case "hex":
        this.add({ kind: "star", x: tx + rand(-4, 4), y: ty + rand(-4, 4), vx: rand(-0.04, 0.04) + back.x * 0.03, vy: rand(-0.06, 0.02), born: t, life: rand(520, 820), size: rand(2.4, 4.6), rot: rand(0, TAU), vr: rand(-0.006, 0.006), color: Math.random() < 0.6 ? "#b77cff" : "#ffd400" });
        break;
      case "shade":
        this.add({ kind: "smoke", x: tx + rand(-3, 3), y: ty + rand(-3, 3), vx: back.x * 0.02, vy: -0.015, born: t, life: rand(420, 600), size: rand(3, 5), rot: 0, vr: 0, color: INK, edge: Math.random() < 0.3 ? "#e4007c" : undefined });
        break;
      case "splash":
        if (m.speed > 0.5) {
          this.add({ kind: "drop", x: tx, y: ty, vx: back.x * rand(0.1, 0.25) + rand(-0.05, 0.05), vy: back.y * rand(0.1, 0.25) - rand(0.05, 0.15), born: t, life: 640, size: rand(1.8, 3), rot: 0, vr: 0, color: "#0a7ccf", g: 0.0009 });
        }
        break;
      case "bloom":
        if (m.anchor) this.add({ kind: "leaf", x: (x + m.anchor.x) / 2 + rand(-8, 8), y: (y + m.anchor.y) / 2 + rand(-8, 8), vx: rand(-0.03, 0.03), vy: 0.04, born: t, life: 900, size: rand(3, 4.5), rot: rand(0, TAU), vr: rand(-0.004, 0.004), color: "#2f9e44" });
        break;
      case "thunderhead": {
        const a = Math.atan2(back.y, back.x) + rand(-1, 1);
        this.add({ kind: "spark", x: x + rand(2, 12), y: y + rand(4, 20), vx: Math.cos(a) * rand(0.1, 0.3), vy: Math.sin(a) * rand(0.1, 0.3), born: t, life: rand(160, 240), size: rand(4, 7), rot: a, vr: 0, color: "#bfe3ff" });
        if (Math.random() < 0.3) this.add({ kind: "smoke", x: tx, y: ty - 4, vx: back.x * 0.02, vy: -0.02, born: t, life: 700, size: rand(4, 6), rot: 0, vr: 0, color: "#8ea2bf" });
        break;
      }
      case "sigil":
        this.add({ kind: "star", x: tx + rand(-4, 4), y: ty + rand(-4, 4), vx: rand(-0.04, 0.04), vy: rand(-0.05, 0.02), born: t, life: rand(420, 700), size: rand(2.2, 3.8), rot: rand(0, TAU), vr: 0.008, color: Math.random() < 0.5 ? "#f59e0b" : "#fbbf24" });
        break;
      case "nocturne":
        this.add({ kind: "smoke", x: tx + rand(-3, 3), y: ty + rand(-3, 3), vx: back.x * 0.03, vy: -0.01, born: t, life: rand(380, 520), size: rand(3, 4.5), rot: 0, vr: 0, color: "#2b2f3a", edge: Math.random() < 0.2 ? "#94a3b8" : undefined });
        break;
      case "carapace":
        this.add({ kind: "pixel", x: tx + rand(-5, 5), y: ty + rand(-5, 5), vx: back.x * 0.03 + rand(-0.02, 0.02), vy: rand(-0.02, 0.02), born: t, life: rand(380, 560), size: rand(2.4, 3.6), rot: 0, vr: 0, color: Math.random() < 0.6 ? "#c084fc" : "#0f766e" });
        break;
      case "menagerie":
        if (m.speed > 0.8) {
          this.add({ kind: "petal", x: tx + rand(-4, 4), y: ty + rand(-4, 4), vx: back.x * 0.06 + rand(-0.03, 0.03), vy: rand(-0.03, 0.03), born: t, life: 700, size: rand(2.2, 3.2), rot: rand(0, TAU), vr: rand(-0.01, 0.01), color: Math.random() < 0.5 ? "#f4f1e8" : "#65a30d", edge: INK });
        } else {
          // Paw prints, left and right.
          const side = Math.floor(m.acc * 10) % 2 ? 1 : -1;
          this.add({ kind: "drop", x: tx - m.dir.y * 4 * side, y: ty + m.dir.x * 4 * side, vx: 0, vy: 0, born: t, life: 900, size: 2, rot: 0, vr: 0, color: "#4d7c0f" });
        }
        break;
      case "marshal":
        this.add({ kind: "dust", x: tx + rand(-3, 3), y: ty + rand(-2, 3), vx: back.x * 0.03, vy: -0.015, born: t, life: 480, size: rand(2.6, 4), rot: 0, vr: 0, color: "#d6c3a3" });
        break;
      case "inkwell":
        this.add({ kind: "drop", x: tx + rand(-2, 2), y: ty, vx: back.x * 0.03, vy: 0.02, born: t, life: 700, size: rand(1.4, 2.6), rot: 0, vr: 0, color: INK, g: 0.0011 });
        break;
      case "kunai":
        this.add({ kind: "leaf", x: tx + rand(-6, 6), y: ty + rand(-6, 6), vx: back.x * 0.05 + rand(-0.04, 0.04), vy: rand(-0.05, 0.01), born: t, life: 800, size: rand(2.6, 3.6), rot: rand(0, TAU), vr: rand(-0.012, 0.012), color: Math.random() < 0.7 ? "#4d7c0f" : "#84cc16" });
        break;
    }
  }

  /** Bloom swings: a vine to a point overhead, let go and caught again as it travels. */
  private swing(m: Mover, x: number, y: number, t: number) {
    const moving = t - m.movedAt < 420 && m.speed > 0.15;
    if (!moving) {
      if (m.anchor && t - m.movedAt > 420) m.anchor = null;
      return;
    }
    const far = m.anchor && (Math.hypot(m.anchor.x - x, m.anchor.y - y) > 250 || m.anchor.y > y - 20);
    if (!m.anchor || far) {
      m.anchor = latchPoint({ x, y }, m.dir, this.anchors(), this.w, this.h);
      for (let i = 0; i < 4; i++) {
        this.add({ kind: "leaf", x: m.anchor.x, y: m.anchor.y, vx: rand(-0.08, 0.08), vy: rand(-0.08, 0.02), born: t, life: 700, size: rand(3, 4.5), rot: rand(0, TAU), vr: rand(-0.01, 0.01), color: i % 2 ? "#2f9e44" : "#7bd38a" });
      }
    }
  }

  /** What a hero does when it stops dead. */
  private land(hero: HeroId, x: number, y: number, t: number) {
    const cx = x + 10;
    const cy = y + 16;
    switch (hero) {
      case "volt":
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU;
          this.add({ kind: "spark", x: cx, y: cy, vx: Math.cos(a) * 0.35, vy: Math.sin(a) * 0.35, born: t, life: 240, size: 7, rot: a, vr: 0, color: "#ffd400" });
        }
        break;
      case "gale":
        this.add({ kind: "ring", x: cx, y: cy + 10, vx: 0, vy: 0, born: t, life: 460, size: 8, rot: 0, vr: 0, color: "#29b6f6", squash: 0.35 });
        this.add({ kind: "ring", x: cx, y: cy + 10, vx: 0, vy: 0, born: t + 90, life: 460, size: 6, rot: 0, vr: 0, color: "#9be7ff", squash: 0.35 });
        break;
      case "brick":
        for (let i = 0; i < 6; i++) {
          const a = Math.PI + (i / 5) * Math.PI;
          this.add({ kind: "dust", x: cx, y: cy + 12, vx: Math.cos(a) * 0.12, vy: Math.sin(a) * 0.05, born: t, life: 620, size: rand(5, 8), rot: 0, vr: 0, color: "#d9d3c6", edge: INK });
        }
        for (let i = 0; i < 5; i++) {
          this.add({ kind: "crack", x: cx, y: cy + 12, vx: 0, vy: 0, born: t, life: 700, size: rand(14, 24), rot: Math.PI + (i / 4) * Math.PI + rand(-0.2, 0.2), vr: 0, color: INK });
        }
        this.add({ kind: "text", x: cx + 18, y: cy - 14, vx: 0, vy: -0.03, born: t, life: 650, size: 15, rot: -0.12, vr: 0, color: "#d6321a", text: "THUD" });
        break;
      case "gearhead":
        this.add({ kind: "text", x: x + 22, y: y - 6, vx: 0, vy: 0, born: t, life: 1000, size: 9.5, rot: 0, vr: 0, color: "#00a4d6", text: `X ${Math.round(x)} · Y ${Math.round(y)}` });
        this.add({ kind: "ring", x, y, vx: 0, vy: 0, born: t, life: 420, size: 14, rot: 0, vr: 0, color: "#00a4d6", squash: 1 });
        break;
      case "hex":
        this.add({ kind: "glyph", x: cx, y: cy, vx: 0, vy: 0, born: t, life: 800, size: 16, rot: 0, vr: 0.004, color: "#b77cff", edge: "#ffd400" });
        break;
      case "shade":
        this.puff(hero, x, y, t);
        break;
      case "splash":
        this.add({ kind: "ring", x: cx, y: cy + 10, vx: 0, vy: 0, born: t, life: 560, size: 7, rot: 0, vr: 0, color: "#0a7ccf", squash: 0.4 });
        this.add({ kind: "ring", x: cx, y: cy + 10, vx: 0, vy: 0, born: t + 140, life: 560, size: 5, rot: 0, vr: 0, color: "#7fe0ff", squash: 0.4 });
        break;
      case "bloom":
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          this.add({ kind: "petal", x: cx, y: cy, vx: Math.cos(a) * 0.1, vy: Math.sin(a) * 0.1 - 0.03, born: t, life: 700, size: 3.6, rot: a, vr: 0.006, color: i % 2 ? "#ff5fa8" : "#e4007c", edge: INK });
        }
        break;
      case "tether":
        // The line snaps loose.
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + 0.3;
          this.add({ kind: "spark", x: cx, y: cy, vx: Math.cos(a) * 0.25, vy: Math.sin(a) * 0.25, born: t, life: 220, size: 6, rot: a, vr: 0, color: "#ff8a5c" });
        }
        break;
      case "thunderhead":
        // Lightning from the top of the screen down onto it.
        this.add({ kind: "bolt", x, y, vx: 0, vy: 0, born: t, life: 320, size: 1, rot: 0, vr: 0, color: "#bfe3ff" });
        this.add({ kind: "ring", x: cx, y: cy + 8, vx: 0, vy: 0, born: t, life: 480, size: 8, rot: 0, vr: 0, color: "#3b6fd8", squash: 0.4 });
        break;
      case "sigil":
        this.add({ kind: "glyph", x: cx, y: cy, vx: 0, vy: 0, born: t, life: 800, size: 17, rot: 0, vr: -0.004, color: "#f59e0b", edge: "#d97706" });
        break;
      case "paragon":
      case "sovereign": {
        const color = hero === "paragon" ? "#c9971a" : "#dc2626";
        this.add({ kind: "ring", x: cx, y: cy + 12, vx: 0, vy: 0, born: t, life: 520, size: 9, rot: 0, vr: 0, color, squash: 0.35 });
        for (let i = 0; i < 4; i++) this.add({ kind: "dust", x: cx + (i - 1.5) * 6, y: cy + 12, vx: (i - 1.5) * 0.05, vy: -0.02, born: t, life: 560, size: 4, rot: 0, vr: 0, color: "#e7e0cf", edge: INK });
        break;
      }
      case "nocturne":
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          this.add({ kind: "smoke", x: x + 10, y: y + 14, vx: Math.cos(a) * 0.05, vy: Math.sin(a) * 0.05, born: t, life: 480, size: rand(4, 6), rot: 0, vr: 0, color: "#2b2f3a", edge: "#94a3b8" });
        }
        break;
      case "carapace":
        this.add({ kind: "ring", x: cx, y: cy, vx: 0, vy: 0, born: t, life: 420, size: 10, rot: 0, vr: 0, color: "#c084fc", squash: 1 });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          this.add({ kind: "pixel", x: cx, y: cy, vx: Math.cos(a) * 0.12, vy: Math.sin(a) * 0.12, born: t, life: 460, size: 3, rot: 0, vr: 0, color: "#c084fc" });
        }
        break;
      case "menagerie":
        this.add({ kind: "text", x: cx + 14, y: cy - 12, vx: 0, vy: -0.03, born: t, life: 650, size: 15, rot: -0.1, vr: 0, color: "#f97316", text: "RAWR" });
        break;
      case "marshal":
        this.add({ kind: "text", x: x + 22, y: y - 4, vx: 0, vy: -0.01, born: t, life: 700, size: 9.5, rot: 0, vr: 0, color: "#8b6b4a", text: "CLICK · CLICK" });
        this.add({ kind: "smoke", x: x + 2, y: y - 2, vx: 0.01, vy: -0.04, born: t, life: 600, size: 3, rot: 0, vr: 0, color: "#9ca3af" });
        break;
      case "inkwell":
        for (let i = 0; i < 5; i++) {
          const a = Math.PI * (0.15 + (i / 4) * 0.7);
          this.add({ kind: "drop", x: cx, y: cy + 8, vx: Math.cos(a) * 0.12 * (i % 2 ? 1 : -1), vy: -0.12, born: t, life: 700, size: rand(1.6, 2.6), rot: 0, vr: 0, color: INK, g: 0.0012 });
        }
        this.add({ kind: "ring", x: cx, y: cy + 10, vx: 0, vy: 0, born: t, life: 500, size: 7, rot: 0, vr: 0, color: INK, squash: 0.35 });
        break;
      case "kunai":
        this.puff(hero, x, y, t);
        this.add({ kind: "text", x: cx + 14, y: cy - 12, vx: 0, vy: -0.03, born: t, life: 600, size: 15, rot: -0.1, vr: 0, color: "#f59e0b", text: "POOF" });
        break;
    }
  }

  /** Draw the frame; cheap when nothing is happening. */
  draw(t: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.parts = this.parts.filter((p) => t - p.born < p.life);
    this.shots = this.shots.filter((s) => t - s.born < s.ms + HOLD_MS);
    const trails = [...this.movers.values()].some((m) => t - m.movedAt < 700 || m.anchor);
    const busy = this.parts.length > 0 || this.shots.length > 0 || !!this.aimAt || trails;
    if (!busy && !this.dirty) return;
    this.dirty = busy;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const m of this.movers.values()) this.drawTrail(ctx, m, t);
    if (this.aimAt) this.drawAim(ctx, t);
    for (const s of this.shots) this.drawShot(ctx, s, t);
    for (const p of this.parts) this.drawPart(ctx, p, t);
    ctx.globalAlpha = 1;
  }

  private drawTrail(ctx: CanvasRenderingContext2D, m: Mover, t: number) {
    const recent = (ms: number) => m.pts.filter((p) => t - p.t < ms);
    if (m.hero === "volt") {
      const pts = recent(170);
      if (pts.length < 3 || Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 30) return;
      const path = pts.map((p, i) => ({ x: p.x + 8 + (i === pts.length - 1 ? 0 : rand(-5, 5)), y: p.y + 14 + (i === pts.length - 1 ? 0 : rand(-5, 5)) }));
      for (const [width, color, alpha] of [[4.4, INK, 0.9], [2.4, "#ffd400", 1], [0.9, "#fff", 1]] as const) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        path.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
      }
    } else if (m.hero === "gale") {
      const pts = recent(520);
      if (pts.length < 2) return;
      for (const wing of [WING_L, WING_R]) {
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          ctx.globalAlpha = Math.max(0, 1 - (t - b.t) / 520) * 0.75;
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(a.x + wing.x, a.y + wing.y);
          ctx.lineTo(b.x + wing.x, b.y + wing.y);
          ctx.stroke();
          ctx.strokeStyle = "#29b6f6";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    } else if (m.hero === "gearhead") {
      // The predicted path, dashed, ahead of it.
      if (m.speed > 0.4 && t - m.movedAt < 80) {
        const len = Math.min(140, m.speed * 90);
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = "#00a4d6";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 4]);
        const last = m.pts[m.pts.length - 1];
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(last.x + m.dir.x * len, last.y + m.dir.y * len);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeRect(last.x + m.dir.x * len - 3, last.y + m.dir.y * len - 3, 6, 6);
      }
    } else if (m.hero === "tether" && m.anchor) {
      // A taut grapple line from the hook overhead to the cursor.
      const last = m.pts[m.pts.length - 1];
      const fade = Math.max(0, 1 - Math.max(0, t - m.movedAt - 120) / 300);
      if (!fade) return;
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(m.anchor.x, m.anchor.y);
      ctx.lineTo(last.x + 2, last.y + 3);
      ctx.stroke();
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 0.6;
      ctx.stroke();
      this.hook(ctx, m.anchor.x, m.anchor.y);
    } else if ((m.hero === "paragon" || m.hero === "sovereign") && t - m.movedAt < 500) {
      // A cape streaming out behind, rippling.
      const pts = recent(460);
      if (pts.length < 3) return;
      const color = m.hero === "paragon" ? "#0f5e6b" : "#7f1d1d";
      // Square ends, so the overlapping pieces of cloth do not stack into dots.
      ctx.lineCap = "butt";
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const age = (t - b.t) / 460;
        const wave = Math.sin(b.t / 40) * 2;
        ctx.globalAlpha = Math.max(0, 1 - age) * 0.9;
        ctx.strokeStyle = color;
        ctx.lineWidth = 9 * (1 - age) + 1;
        ctx.beginPath();
        ctx.moveTo(a.x + 2, a.y + 14 + wave);
        ctx.lineTo(b.x + 2, b.y + 14 + wave);
        ctx.stroke();
      }
      ctx.lineCap = "round";
    } else if (m.hero === "kunai" && m.speed > 0.7) {
      // The shadow double, a step behind.
      const pts = recent(160);
      const behind = pts[0];
      if (behind) this.ghost(ctx, behind.x, behind.y, "#3730a3", 0.3);
    } else if (m.hero === "bloom" && m.anchor) {
      const last = m.pts[m.pts.length - 1];
      const fade = Math.max(0, 1 - Math.max(0, t - m.movedAt - 120) / 300);
      if (!fade) return;
      const tip = { x: last.x + 3, y: last.y + 5 };
      const sag = 26 * Math.max(0.2, 1 - m.speed / 2.2);
      const c = { x: (tip.x + m.anchor.x) / 2 - m.dir.x * 10, y: (tip.y + m.anchor.y) / 2 + sag };
      ctx.globalAlpha = fade;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(m.anchor.x, m.anchor.y);
      ctx.quadraticCurveTo(c.x, c.y, tip.x, tip.y);
      ctx.stroke();
      ctx.strokeStyle = "#2f9e44";
      ctx.lineWidth = 2;
      ctx.stroke();
      // Leaves along it, and a curl where it holds on.
      for (const k of [0.3, 0.62]) {
        const px = (1 - k) * (1 - k) * m.anchor.x + 2 * (1 - k) * k * c.x + k * k * tip.x;
        const py = (1 - k) * (1 - k) * m.anchor.y + 2 * (1 - k) * k * c.y + k * k * tip.y;
        this.leaf(ctx, px, py, 3.6, k * 5, "#7bd38a");
      }
      ctx.strokeStyle = "#2f9e44";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(m.anchor.x, m.anchor.y, 3.4, 0, TAU * 0.8);
      ctx.stroke();
    }
  }

  private drawAim(ctx: CanvasRenderingContext2D, t: number) {
    const a = this.aimAt!;
    const k = Math.min(1, (t - a.since) / 260);
    const color = glowOf(heroBy(a.hero));
    ctx.globalAlpha = 0.45 * k;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2, 5]);
    ctx.lineDashOffset = -t / 30;
    ctx.beginPath();
    ctx.moveTo(a.from.x, a.from.y);
    ctx.lineTo(a.to.x, a.to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.8 * k;
    ctx.lineWidth = 1.6;
    const r = 9 + Math.sin(t / 180) * 1.5;
    ctx.beginPath();
    ctx.arc(a.to.x, a.to.y, r, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * TAU + t / 900;
      ctx.beginPath();
      ctx.moveTo(a.to.x + Math.cos(ang) * (r + 2), a.to.y + Math.sin(ang) * (r + 2));
      ctx.lineTo(a.to.x + Math.cos(ang) * (r + 6), a.to.y + Math.sin(ang) * (r + 6));
      ctx.stroke();
    }
  }

  private drawShot(ctx: CanvasRenderingContext2D, s: Shot, t: number) {
    const e = t - s.born;
    const p = Math.min(1, e / s.ms);
    const ease = 1 - Math.pow(1 - p, 2);
    const fade = e > s.ms ? Math.max(0, 1 - (e - s.ms) / HOLD_MS) : 1;
    const dx = s.to.x - s.from.x;
    const dy = s.to.y - s.from.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const at = (k: number, bend = 0) => ({ x: s.from.x + dx * k + nx * bend, y: s.from.y + dy * k + ny * bend });
    ctx.globalAlpha = fade;
    switch (s.hero) {
      case "volt": {
        // A bolt the whole way at once, re-forked every frame.
        const path = Array.from({ length: 9 }, (_, i) => at(i / 8, i === 0 || i === 8 ? 0 : rand(-9, 9)));
        for (const [w, c] of [[4.6, INK], [2.6, "#ffd400"], [1, "#fff"]] as const) {
          ctx.strokeStyle = c;
          ctx.lineWidth = w;
          ctx.beginPath();
          path.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
          ctx.stroke();
        }
        break;
      }
      case "gale":
        // Rings of air punched along the line.
        for (let i = 0; i < 3; i++) {
          const k = Math.max(0, Math.min(1, ease - i * 0.14));
          if (k <= 0 || k >= 1) continue;
          const q = at(k);
          ctx.strokeStyle = i ? "#9be7ff" : "#29b6f6";
          ctx.lineWidth = 2.4 - i * 0.6;
          ctx.save();
          ctx.translate(q.x, q.y);
          ctx.rotate(Math.atan2(dy, dx));
          ctx.beginPath();
          ctx.ellipse(0, 0, 4, 9 + i * 2, 0, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
        break;
      case "brick": {
        // A crack runs across to it.
        const n = 8;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= n; i++) {
          const k = (i / n) * ease;
          const q = at(k, i === 0 ? 0 : s.seed[i] * 6);
          if (i) ctx.lineTo(q.x, q.y);
          else ctx.moveTo(q.x, q.y);
        }
        ctx.stroke();
        if (p < 1) this.dot(ctx, at(ease).x, at(ease).y, 5, "#d9d3c6", INK);
        break;
      }
      case "gearhead": {
        // A beam, straight and instant, thinning as it fires.
        const w = 1 + (1 - p) * 4;
        ctx.strokeStyle = "#00a4d6";
        ctx.lineWidth = w + 2;
        ctx.globalAlpha = fade * 0.5;
        ctx.beginPath();
        ctx.moveTo(s.from.x, s.from.y);
        ctx.lineTo(s.to.x, s.to.y);
        ctx.stroke();
        ctx.globalAlpha = fade;
        ctx.strokeStyle = "#e9fbff";
        ctx.lineWidth = w * 0.5;
        ctx.stroke();
        ctx.strokeStyle = "#00a4d6";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(s.to.x - 8, s.to.y - 8, 16, 16);
        break;
      }
      case "hex": {
        // A bolt of magic on a curve, sparkling.
        const q = at(ease, Math.sin(ease * Math.PI) * 40 * (s.seed[0] > 0 ? 1 : -1));
        if (p < 1) {
          this.dot(ctx, q.x, q.y, 6, "#b77cff", "#ffd400");
          this.add({ kind: "star", x: q.x, y: q.y, vx: rand(-0.03, 0.03), vy: rand(-0.03, 0.03), born: t, life: 380, size: rand(2, 3.6), rot: 0, vr: 0.01, color: Math.random() < 0.5 ? "#b77cff" : "#ffd400" });
        }
        break;
      }
      case "shade": {
        // It blinks there through the shadows: a dashed path and a shadow flitting along it.
        ctx.strokeStyle = "#e4007c";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.moveTo(s.from.x, s.from.y);
        const q = at(ease);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (p < 1) this.dot(ctx, q.x, q.y, 6, INK, "#e4007c");
        break;
      }
      case "splash": {
        // A jet of water arcing over, droplets in the air.
        ctx.fillStyle = "#0a7ccf";
        for (let i = 0; i < 7; i++) {
          const k = ease - i * 0.05;
          if (k <= 0) continue;
          const q = at(k);
          const lift = -Math.sin(k * Math.PI) * Math.min(70, len * 0.35);
          ctx.beginPath();
          ctx.arc(q.x, q.y + lift, 3.2 - i * 0.35, 0, TAU);
          ctx.fill();
        }
        break;
      }
      case "tether": {
        // A grapple line shoots out straight, hooks on, and reels back.
        const reach = e < s.ms ? ease : Math.max(0, 1 - (e - s.ms) / HOLD_MS);
        const end = at(reach);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(s.from.x, s.from.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        ctx.strokeStyle = "#f8fafc";
        ctx.lineWidth = 0.6;
        ctx.stroke();
        this.hook(ctx, end.x, end.y);
        break;
      }
      case "thunderhead": {
        // The storm maul spins out to it and flies back.
        const k = e < s.ms ? ease : Math.max(0, 1 - (e - s.ms) / HOLD_MS);
        const q = at(k, Math.sin(k * Math.PI) * 18);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(e / 40);
        ctx.fillStyle = "#6b7a94";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1;
        ctx.fillRect(-1.2, 0, 2.4, 9);
        ctx.strokeRect(-1.2, 0, 2.4, 9);
        ctx.fillStyle = "#8ea2bf";
        ctx.fillRect(-6, -4, 12, 6);
        ctx.strokeRect(-6, -4, 12, 6);
        ctx.restore();
        if (e >= s.ms * 0.9 && e < s.ms + 90) {
          ctx.strokeStyle = "#bfe3ff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(s.to.x + rand(-4, 4), s.to.y - 28);
          ctx.lineTo(s.to.x + rand(-5, 5), s.to.y - 14);
          ctx.lineTo(s.to.x, s.to.y);
          ctx.stroke();
        }
        break;
      }
      case "sigil": {
        // Ring gates open here and there; it steps through one and out of the other.
        const open = Math.min(1, e / 120) * fade;
        for (const [q, r] of [[s.from, 10], [s.to, 12]] as const) {
          ctx.globalAlpha = open;
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 1.8;
          ctx.setLineDash([2, 2.5]);
          ctx.lineDashOffset = -e / 20;
          ctx.beginPath();
          ctx.ellipse(q.x, q.y, r * open, r * 0.45 * open, 0, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (p < 0.5) this.ghost(ctx, s.from.x, s.from.y, "#b45309", 0.6 * (1 - p * 2));
        else this.ghost(ctx, s.to.x, s.to.y, "#b45309", 0.6 * fade * Math.min(1, (p - 0.5) * 2));
        break;
      }
      case "paragon":
      case "sovereign": {
        // Twin beams from the eyes.
        const end = at(Math.min(1, e / 60));
        const [outer, core] = s.hero === "paragon" ? ["#ffd94d", "#fffbe6"] : ["#dc2626", "#ffd1d1"];
        for (const off of [-1.8, 1.8]) {
          const ox = nx * off;
          const oy = ny * off;
          ctx.globalAlpha = fade;
          ctx.strokeStyle = outer;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(s.from.x + ox, s.from.y + oy);
          ctx.lineTo(end.x + ox, end.y + oy);
          ctx.stroke();
          ctx.strokeStyle = core;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        break;
      }
      case "nocturne": {
        // A crescent blade curves out to it and loops back the other way.
        const out = e < s.ms;
        const k = out ? ease : Math.max(0, 1 - (e - s.ms) / HOLD_MS);
        const q = at(k, Math.sin(k * Math.PI) * (out ? 36 : -36));
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(e / 30);
        ctx.fillStyle = "#2b2f3a";
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(0, 0, 7, -2.4, 2.4);
        ctx.arc(2.6, 0, 5.4, 2.1, -2.1, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "carapace": {
        // A violet cannon beam, hex rings riding it.
        const end = at(Math.min(1, e / 70));
        ctx.globalAlpha = fade;
        ctx.strokeStyle = "#c084fc";
        ctx.lineWidth = 5 * (1 - p) + 2;
        ctx.beginPath();
        ctx.moveTo(s.from.x, s.from.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        ctx.strokeStyle = "#faf5ff";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        for (let i = 0; i < 3; i++) {
          const q = at(((e / 260 + i / 3) % 1) * Math.min(1, e / 70));
          this.hex(ctx, q.x, q.y, 5, "#0f766e");
        }
        break;
      }
      case "menagerie": {
        // It charges there as a rhino, kicking up dust.
        const q = at(ease);
        if (p < 1) {
          ctx.globalAlpha = 1;
          this.dot(ctx, q.x, q.y, 6, "#65a30d", INK);
          ctx.fillStyle = "#f4f1e8";
          ctx.beginPath();
          ctx.moveTo(q.x + (dx / len) * 6, q.y + (dy / len) * 6);
          ctx.lineTo(q.x + (dx / len) * 11 + nx * 2, q.y + (dy / len) * 11 + ny * 2);
          ctx.lineTo(q.x + (dx / len) * 6 + nx * 3, q.y + (dy / len) * 6 + ny * 3);
          ctx.fill();
          if (Math.random() < 0.5) this.add({ kind: "dust", x: q.x, y: q.y + 4, vx: (-dx / len) * 0.04, vy: -0.02, born: t, life: 420, size: 3, rot: 0, vr: 0, color: "#d6c3a3" });
        }
        break;
      }
      case "marshal": {
        // A bullet: a muzzle flash, a tracer, and a ricochet off whatever it hits.
        if (e < 80) this.star(ctx, s.from.x, s.from.y, 7, e / 20, "#facc15");
        if (p < 1) {
          const a = at(Math.max(0, ease - 0.08));
          const b = at(ease);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = "#fde68a";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        } else {
          const k = (e - s.ms) / HOLD_MS;
          const rx = s.to.x + (-dx / len + nx * (s.seed[2] > 0 ? 1 : -1)) * 60 * k;
          const ry = s.to.y + (-dy / len + ny * (s.seed[2] > 0 ? 1 : -1)) * 60 * k;
          ctx.globalAlpha = fade;
          ctx.strokeStyle = "#fde68a";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(rx - (rx - s.to.x) * 0.25, ry - (ry - s.to.y) * 0.25);
          ctx.lineTo(rx, ry);
          ctx.stroke();
        }
        break;
      }
      case "inkwell": {
        // A blob of ink lobbed over, dripping.
        const q = at(ease);
        const lift = -Math.sin(ease * Math.PI) * Math.min(60, len * 0.3);
        if (p < 1) {
          ctx.globalAlpha = 1;
          this.dot(ctx, q.x, q.y + lift, 4.4, INK);
          if (Math.random() < 0.4) this.add({ kind: "drop", x: q.x, y: q.y + lift, vx: 0, vy: 0.02, born: t, life: 500, size: 1.6, rot: 0, vr: 0, color: INK, g: 0.001 });
        }
        break;
      }
      case "kunai": {
        // The shadow double dashes there with a spinning orb, leaving smoke.
        const q = at(ease);
        if (p < 1) {
          this.ghost(ctx, q.x, q.y, "#3730a3", 0.55);
          ctx.globalAlpha = 0.9;
          this.dot(ctx, q.x, q.y, 4.2, "#93c5fd");
          ctx.strokeStyle = "#eff6ff";
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 2.6, e / 30, e / 30 + 4);
          ctx.stroke();
          if (Math.random() < 0.4) this.add({ kind: "smoke", x: q.x + 6, y: q.y + 10, vx: 0, vy: -0.02, born: t, life: 360, size: 3, rot: 0, vr: 0, color: "#6366f1" });
        }
        break;
      }
      case "bloom": {
        // A vine shoots out, holds on, and is reeled back in.
        const reach = e < s.ms ? ease : Math.max(0, 1 - (e - s.ms) / HOLD_MS);
        const end = at(reach);
        const c = at(reach / 2, 14 * s.seed[1]);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(s.from.x, s.from.y);
        ctx.quadraticCurveTo(c.x, c.y, end.x, end.y);
        ctx.stroke();
        ctx.strokeStyle = "#2f9e44";
        ctx.lineWidth = 2;
        ctx.stroke();
        this.leaf(ctx, c.x, c.y, 4, 1, "#7bd38a");
        if (reach > 0.95) {
          ctx.strokeStyle = "#2f9e44";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(end.x, end.y, 6, 0, TAU * 0.85);
          ctx.stroke();
        }
        break;
      }
    }
  }

  private drawPart(ctx: CanvasRenderingContext2D, p: Part, t: number) {
    const e = t - p.born;
    if (e < 0) return;
    const k = e / p.life;
    const x = p.x + p.vx * e;
    const y = p.y + p.vy * e + (p.g ? 0.5 * p.g * e * e : 0);
    const rot = p.rot + p.vr * e;
    ctx.globalAlpha = Math.max(0, 1 - k);
    switch (p.kind) {
      case "spark": {
        const l = p.size * (1 - k * 0.5);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(rot) * l, y + Math.sin(rot) * l);
        ctx.stroke();
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        break;
      }
      case "shred": {
        // A ragged scrap of clear plastic, catching the light as it tumbles.
        const r = p.size;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.scale(1, Math.abs(Math.cos(rot * 2)) * 0.7 + 0.3);
        ctx.beginPath();
        ctx.moveTo(-r, -r * 0.5);
        ctx.lineTo(r * 0.3, -r * 0.8);
        ctx.lineTo(r, r * 0.2);
        ctx.lineTo(-r * 0.2, r * 0.7);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, 1 - k) * 0.9;
        ctx.fill();
        ctx.strokeStyle = "rgba(20, 20, 20, 0.55)";
        ctx.lineWidth = 0.7;
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "pixel":
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(x), Math.round(y), p.size, p.size);
        break;
      case "smoke":
        ctx.globalAlpha = Math.max(0, 1 - k) * Math.min(1, e / 60) * 0.2;
        this.dot(ctx, x, y, p.size * (1 + k * 2.4), p.color, p.edge);
        break;
      case "drop":
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, TAU);
        ctx.fill();
        break;
      case "dust":
        ctx.globalAlpha = Math.max(0, 1 - k) * 0.85;
        this.dot(ctx, x, y, p.size * (1 + k * 0.8), p.color, p.edge);
        break;
      case "leaf":
        this.leaf(ctx, x + Math.sin(e / 160) * 4, y, p.size, rot, p.color);
        break;
      case "petal":
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = p.edge ?? INK;
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 0.6, p.size, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        break;
      case "star":
        this.star(ctx, x, y, p.size * (1 - k * 0.4), rot, p.color);
        break;
      case "ring":
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2 * (1 - k) + 0.6;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * (1 + k * 3), p.size * (1 + k * 3) * (p.squash ?? 1), 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
        break;
      case "crack": {
        const l = p.size * Math.min(1, e / 120);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(p.rot) * l * 0.5 + 2, y + Math.sin(p.rot) * l * 0.5 * 0.4);
        ctx.lineTo(x + Math.cos(p.rot) * l, y + Math.sin(p.rot) * l * 0.4);
        ctx.stroke();
        break;
      }
      case "text":
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.rot);
        if (p.size > 12) {
          ctx.font = `${p.size}px Anton, Impact, sans-serif`;
          ctx.lineWidth = 3;
          ctx.strokeStyle = INK;
          ctx.strokeText(p.text ?? "", 0, 0);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text ?? "", 0, 0);
        } else {
          ctx.font = `600 ${p.size}px ui-monospace, monospace`;
          const w = ctx.measureText(p.text ?? "").width;
          ctx.fillStyle = INK;
          ctx.fillRect(-4, -p.size - 2, w + 8, p.size + 6);
          ctx.fillStyle = p.color;
          ctx.fillRect(-4, -p.size - 2, 2.5, p.size + 6);
          ctx.fillStyle = "#fbfbf9";
          ctx.fillText(p.text ?? "", 1, 1);
        }
        ctx.restore();
        break;
      case "bolt": {
        // Lightning from the top of the screen down to the point.
        const jag = (i: number) => (i === 0 || i === 8 ? 0 : rand(-12, 12));
        for (const [w, c] of [[4.6, INK], [2.4, p.color], [1, "#fff"]] as const) {
          ctx.strokeStyle = c;
          ctx.lineWidth = w;
          ctx.beginPath();
          for (let i = 0; i <= 8; i++) {
            const yy = (y * i) / 8;
            const xx = x + 8 + jag(i);
            if (i) ctx.lineTo(xx, yy);
            else ctx.moveTo(xx, yy);
          }
          ctx.stroke();
        }
        break;
      }
      case "glyph": {
        const r = p.size * (0.6 + Math.min(1, e / 200) * 0.4);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.66, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = p.edge ?? p.color;
        ctx.beginPath();
        for (let i = 0; i <= 3; i++) {
          const a = (i / 3) * TAU - Math.PI / 2;
          if (i) ctx.lineTo(Math.cos(a) * r * 0.66, Math.sin(a) * r * 0.66);
          else ctx.moveTo(Math.cos(a) * r * 0.66, Math.sin(a) * r * 0.66);
        }
        ctx.stroke();
        ctx.restore();
        break;
      }
    }
  }

  /** A faint copy of a cursor, tip at (x, y): a double, or someone stepping through a gate. */
  private ghost(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, alpha: number) {
    if (!ARROW_PATH || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x - TIP_PX.x, y - TIP_PX.y);
    ctx.scale(GRID_PX, GRID_PX);
    ctx.fillStyle = color;
    ctx.fill(ARROW_PATH);
    ctx.strokeStyle = "rgba(20, 20, 20, 0.6)";
    ctx.lineWidth = 1;
    ctx.stroke(ARROW_PATH);
    ctx.restore();
  }

  /** A grappling hook, biting at (x, y). */
  private hook(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x + 3, y, 3, Math.PI, 0.2, true);
    ctx.moveTo(x, y);
    ctx.arc(x - 3, y, 3, 0, Math.PI - 0.2);
    ctx.stroke();
  }

  private hex(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6;
      if (i) ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      else ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.stroke();
  }

  private dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, edge?: string) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private leaf(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rot: number, color: string) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.quadraticCurveTo(size * 0.8, 0, 0, size);
    ctx.quadraticCurveTo(-size * 0.8, 0, 0, -size);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, color: string) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 ? r * 0.35 : r;
      const a = (i / 8) * TAU;
      if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
