// A control taking a hero's hit: each power moves it its own way (a zap
// jitters it, a blast pushes it in, a punch shakes it, a glitch skews it...).
// Added on top of whatever the control is already doing, and over quickly.

import type { HeroId } from "@/lib/live/heroes";

interface Hit {
  frames: Keyframe[];
  ms: number;
  /** A second, non-transform effect (a flash or a blink), if any. */
  extra?: Keyframe[];
}

const HITS: Record<HeroId, Hit> = {
  volt: {
    frames: [{ transform: "none" }, { transform: "translate(-2px, 1px)" }, { transform: "translate(2px, -1px)" }, { transform: "translate(-1px, 1px)" }, { transform: "none" }],
    ms: 240,
    extra: [{ filter: "brightness(1.7)" }, { filter: "none" }],
  },
  gale: {
    frames: [{ transform: "none" }, { transform: "translateY(3px) scale(0.94)", offset: 0.3 }, { transform: "translateY(-1px) scale(1.02)", offset: 0.7 }, { transform: "none" }],
    ms: 380,
  },
  brick: {
    frames: [
      { transform: "none" },
      { transform: "translateX(-4px) scale(0.93)", offset: 0.15 },
      { transform: "translateX(4px)", offset: 0.35 },
      { transform: "translateX(-3px)", offset: 0.55 },
      { transform: "translateX(2px)", offset: 0.75 },
      { transform: "none" },
    ],
    ms: 420,
  },
  gearhead: {
    frames: [{ transform: "none" }, { transform: "skewX(-9deg) scale(0.97)", offset: 0.25 }, { transform: "skewX(6deg)", offset: 0.5 }, { transform: "none" }],
    ms: 300,
  },
  hex: {
    frames: [{ transform: "none" }, { transform: "rotate(-8deg) scale(1.06)", offset: 0.35 }, { transform: "rotate(4deg)", offset: 0.7 }, { transform: "none" }],
    ms: 460,
  },
  shade: {
    frames: [{ transform: "none" }, { transform: "scale(0.94)", offset: 0.3 }, { transform: "none" }],
    ms: 360,
    extra: [{ opacity: 1 }, { opacity: 0.25, offset: 0.3 }, { opacity: 1 }],
  },
  splash: {
    frames: [
      { transform: "none" },
      { transform: "scale(1.1, 0.88)", offset: 0.3 },
      { transform: "scale(0.95, 1.06)", offset: 0.6 },
      { transform: "scale(1.02, 0.98)", offset: 0.8 },
      { transform: "none" },
    ],
    ms: 480,
  },
  bloom: {
    frames: [{ transform: "none" }, { transform: "scale(1.1) rotate(4deg)", offset: 0.35 }, { transform: "scale(0.97)", offset: 0.7 }, { transform: "none" }],
    ms: 440,
  },
  tether: {
    // Yanked toward the cursor on the line, and let go.
    frames: [{ transform: "none" }, { transform: "translate(-3px, -2px) scale(1.04)", offset: 0.3 }, { transform: "translate(1px, 1px)", offset: 0.65 }, { transform: "none" }],
    ms: 380,
  },
  thunderhead: {
    frames: [
      { transform: "none" },
      { transform: "translate(-3px, 2px) scale(0.94)", offset: 0.15 },
      { transform: "translate(3px, -2px)", offset: 0.35 },
      { transform: "translate(-2px, 1px)", offset: 0.55 },
      { transform: "none" },
    ],
    ms: 420,
    extra: [{ filter: "brightness(2) saturate(0.6)" }, { filter: "none" }],
  },
  sigil: {
    // Through a ring and back: it shrinks, turns and returns.
    frames: [{ transform: "none" }, { transform: "scale(0.86) rotate(10deg)", offset: 0.4 }, { transform: "scale(1.04) rotate(-3deg)", offset: 0.75 }, { transform: "none" }],
    ms: 460,
    extra: [{ opacity: 1 }, { opacity: 0.35, offset: 0.4 }, { opacity: 1 }],
  },
  paragon: {
    frames: [{ transform: "none" }, { transform: "translateY(4px) scale(0.92)", offset: 0.25 }, { transform: "translateY(-2px) scale(1.03)", offset: 0.6 }, { transform: "none" }],
    ms: 460,
  },
  sovereign: {
    frames: [{ transform: "none" }, { transform: "translateX(-2px)", offset: 0.25 }, { transform: "translateX(2px)", offset: 0.5 }, { transform: "none" }],
    ms: 360,
    extra: [{ filter: "brightness(1.5) sepia(0.6) saturate(3) hue-rotate(-30deg)" }, { filter: "none" }],
  },
  nocturne: {
    frames: [{ transform: "none" }, { transform: "skewX(12deg) translateX(-2px)", offset: 0.25 }, { transform: "skewX(-4deg)", offset: 0.6 }, { transform: "none" }],
    ms: 320,
  },
  carapace: {
    frames: [{ transform: "none" }, { transform: "scale(0.88)", offset: 0.25 }, { transform: "scale(1.05)", offset: 0.6 }, { transform: "none" }],
    ms: 380,
  },
  menagerie: {
    frames: [{ transform: "none" }, { transform: "translateY(-5px) scale(1.06, 0.94)", offset: 0.3 }, { transform: "translateY(1px) scale(0.96, 1.04)", offset: 0.65 }, { transform: "none" }],
    ms: 440,
  },
  marshal: {
    // Hit by a shot: kicked back and spun a touch.
    frames: [{ transform: "none" }, { transform: "translateX(4px) rotate(-6deg)", offset: 0.2 }, { transform: "translateX(-1px) rotate(2deg)", offset: 0.6 }, { transform: "none" }],
    ms: 340,
  },
  inkwell: {
    frames: [{ transform: "none" }, { transform: "scale(0.95)", offset: 0.3 }, { transform: "none" }],
    ms: 520,
    extra: [{ filter: "grayscale(1) contrast(1.6)" }, { filter: "grayscale(1) contrast(1.6)", offset: 0.6 }, { filter: "none" }],
  },
  kunai: {
    frames: [{ transform: "none" }, { transform: "translate(2px, -2px) rotate(4deg)", offset: 0.2 }, { transform: "translate(-1px, 1px)", offset: 0.55 }, { transform: "none" }],
    ms: 300,
    extra: [{ opacity: 1 }, { opacity: 0.2, offset: 0.2 }, { opacity: 1, offset: 0.4 }],
  },
};

export function hitElement(el: Element, hero: HeroId) {
  if (!(el instanceof HTMLElement) || el.tagName === "CANVAS") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const hit = HITS[hero];
  try {
    el.animate(hit.frames, { duration: hit.ms, easing: "cubic-bezier(0.2, 1.1, 0.4, 1)", composite: "add" });
    if (hit.extra) el.animate(hit.extra, { duration: hit.ms, easing: "ease-out" });
  } catch {
    // An engine without additive animation: skip the shake, the press still works.
  }
}
