"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { FIGHT_COOLDOWN_MS, FIGHT_MS, fightOutcome, fightSender, glowOf, heroBy, knockback, REACH_WORLD, rivalry, type HeroId } from "@/lib/live/heroes";
import { bank, boost, glide, kickAt, trail, type Knock } from "@/lib/live/motion";
import { pickTarget, shotMs } from "@/lib/live/powers";
import { usePresence } from "@/lib/live/presence";
import type { FightEvent, PeerPose, ShotEvent, ZapEvent } from "@/lib/live/room";
import { SUIT_MS, SUIT_NAME_AT, suiting } from "@/lib/live/suit";
import type { Stage } from "@/lib/stage/engine";
import { aimAt, NO_AIM, PRESSABLE, sameAim, TYPING, type Aim, type AimKind } from "./aim";
import { hitElement } from "./hit";
import { Clash, Impact, Warp } from "./impactArt";
import { PowerCanvas } from "./powerCanvas";
import { SuperCursor, tipOffset, type CursorState } from "./SuperCursor";

interface Props {
  getStage(): Stage | null;
  session: string;
  /** Your hero: one of the cast, or one forged for you. */
  hero: string;
  /** Your hero is on: your first press anywhere on the page does it. Until then it is dormant. */
  suited: boolean;
  /** Whether the "tap to suit up" pill may show (not over the walkthrough). */
  hint?: boolean;
  /** Someone's cursor was tapped: go with them. */
  onPick?: (session: string) => void;
}

/** How other people's heroes look, from what they last told the room. */
const PEER_STATE: Record<PeerPose, CursorState> = { idle: "rest", move: "rest", hover: "hover", aim: "aim", blocked: "blocked", drag: "rest", click: "act" };
/** What your hero tells the room it is doing, from its own look. */
const TELL: Partial<Record<CursorState, PeerPose>> = { rest: "idle", hover: "hover", aim: "aim", blocked: "blocked" };

/** Things popped out over the page: words, a hero's name, powers landing, scraps, arrivals. */
type Fx =
  | { id: number; kind: "word"; x: number; y: number; text: string; big?: boolean; caption?: string }
  | { id: number; kind: "title"; x: number; y: number; hero: string }
  | { id: number; kind: "impact"; x: number; y: number; hero: HeroId; size: number }
  | { id: number; kind: "clash"; x: number; y: number; a: string; b: string }
  | { id: number; kind: "warp"; x: number; y: number; hero: string };

const FX_MS: Record<Fx["kind"], number> = { word: 700, title: 1500, impact: 720, clash: 820, warp: 720 };

/** A hero thrown out of its usual look for a while (a scrap won or lost, a zap), and maybe off its spot. */
interface Override extends Knock {
  state: CursorState;
}

/** The cursor's size; its tip sits exactly on the pointer. */
const SIZE = 34;
const TIP = tipOffset(SIZE);
/** How near a press must be to another hero's tip to zap them, in pixels. */
const ZAP_PX = 30;
const ZAP_COOLDOWN_MS = 500;
const ZAP_KICK = 36;
/** Your own cursor is only nudged by a hit (it is still your pointer), and only briefly. */
const OWN_KICK = 0.4;
const OWN_KICK_MS = 650;
const SHAKE: Keyframe[] = [
  { transform: "none" },
  { transform: "translate(-6px, 3px)" },
  { transform: "translate(5px, -3px)" },
  { transform: "translate(-3px, 2px)" },
  { transform: "translate(2px, -1px)" },
  { transform: "none" },
];
const THUD: Keyframe[] = [{ transform: "none" }, { transform: "translateY(3px)" }, { transform: "translateY(-1px)" }, { transform: "none" }];
const WORDS = ["POW!", "BAM!", "ZAP!", "KRAK!", "WHAM!"];
/** A press shorter and stiller than this, on nothing in particular, fires a shot. */
const TAP_MS = 350;
const TAP_PX = 8;

/** What a shot can hit: another hero (by session) or a control. */
interface Aimed {
  x: number;
  y: number;
  peer?: string;
  el?: Element;
}

let controlCache: { at: number; list: { el: Element; x: number; y: number; w: number; h: number }[] } = { at: -1e9, list: [] };
/** The controls on screen a shot or a vine can go for: enabled, visible, not the size of the page. */
function controlsOnPage() {
  const now = performance.now();
  if (now - controlCache.at < 250) return controlCache.list;
  const list: typeof controlCache.list = [];
  const area = window.innerWidth * window.innerHeight;
  for (const el of document.querySelectorAll(PRESSABLE)) {
    if (el.matches(':disabled, [aria-disabled="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.width * r.height > area * 0.4) continue;
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue;
    list.push({ el, x: r.left, y: r.top, w: r.width, h: r.height });
  }
  controlCache = { at: now, list };
  return list;
}

let fxSeq = 0;
let lockSeq = 0;
const noSubscribe = () => () => {};
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const motionShown = new WeakMap<HTMLElement, string>();
const fixed = (n: number, digits: number) => (Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n).toFixed(digits);
/** Lean, propulsion and trail, from how fast a cursor is going (restyled only when they change). */
function setMotion(el: HTMLElement, vx: number, vy: number) {
  const t = trail(vx, vy);
  const values = [`${fixed(bank(vx), 1)}deg`, fixed(boost(Math.hypot(vx, vy)), 2), fixed(t.x, 2), fixed(t.y, 2)];
  const key = values.join("|");
  if (motionShown.get(el) === key) return;
  motionShown.set(el, key);
  el.style.setProperty("--bank", values[0]);
  el.style.setProperty("--boost", values[1]);
  el.style.setProperty("--tx", values[2]);
  el.style.setProperty("--ty", values[3]);
}

/** A crackling line from a to b: fixed ends, jittered in between. */
function arcPath(a: { x: number; y: number }, b: { x: number; y: number }, jitter: number[], amp: number): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const pts = [`M${a.x.toFixed(1)} ${a.y.toFixed(1)}`];
  for (let i = 1; i < jitter.length; i++) {
    const k = i / jitter.length;
    const o = jitter[i] * amp * Math.sin(k * Math.PI);
    pts.push(`L${(a.x + dx * k + nx * o).toFixed(1)} ${(a.y + dy * k + ny * o).toFixed(1)}`);
  }
  pts.push(`L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
  return pts.join(" ");
}

/** Restart a one-shot class animation on an element. */
function replay(el: Element | null, cls: string, ms: number) {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  window.setTimeout(() => el.classList.remove(cls), ms);
}

const LOCKED: AimKind[] = ["press", "toggle", "link", "blocked"];

/**
 * Everyone's heroes over the page. Yours is your cursor on a computer, dormant
 * until your first press suits it up; the others glide to where their people
 * are pointing, placed on the stage itself so the same panel lines up on every
 * screen. Suited, your hero locks on to what it is over and hits what you
 * press; heroes that come close square up, and touching ones scrap.
 */
export function HeroLayer({ getStage, session, hero, suited, hint = true, onPick }: Props) {
  const { room, peers } = usePresence();
  const root = useRef<HTMLDivElement>(null);
  const mine = useRef<HTMLDivElement>(null);
  const lockRef = useRef<HTMLDivElement>(null);
  const arcGlow = useRef<SVGPathElement>(null);
  const arcCore = useRef<SVGPathElement>(null);
  const arcGrad = useRef<SVGLinearGradientElement>(null);
  const vsRef = useRef<HTMLSpanElement>(null);
  const powCanvas = useRef<HTMLCanvasElement>(null);
  const powers = useRef<PowerCanvas | null>(null);
  /** The hero you are squaring up to, if close (Shade takes their shape). */
  const [rival, setRival] = useState<{ session: string; hero: string } | null>(null);
  /** Pulling a comic's bag apart. */
  const [grip, setGrip] = useState(false);
  const peerEls = useRef(new Map<string, HTMLDivElement>());
  const [pose, setPose] = useState<CursorState>("rest");
  /** When your suit-up started; 0 once it is over. */
  const [suitAt, setSuitAt] = useState(0);
  const [docked, setDocked] = useState(false);
  const [typing, setTyping] = useState(false);
  // On a computer the hero is the cursor from the moment you arrive, everywhere on the page.
  const coarse = useSyncExternalStore(noSubscribe, () => window.matchMedia("(pointer: coarse)").matches, () => false);
  useEffect(() => {
    if (coarse) return;
    document.documentElement.classList.add("hero-cursor");
    return () => document.documentElement.classList.remove("hero-cursor");
  }, [coarse]);
  const [shown, setShown] = useState(false);
  const [fx, setFx] = useState<Fx[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [lock, setLock] = useState<{ key: number; kind: AimKind; label: string } | null>(null);
  const state = useRef({
    x: -100,
    y: -100,
    vx: 0,
    vy: 0,
    lastMove: 0,
    world: null as null | { view: string; x: number; y: number },
    down: false,
    base: "rest" as CursorState,
    aim: NO_AIM,
    lockEl: null as Element | null,
    lockComic: false,
    dock: null as null | { x: number; y: number },
    suitAt: 0,
    cooldown: new Map<string, number>(),
    zapped: new Map<string, number>(),
    peerScreen: new Map<string, { x: number; y: number }>(),
    peerMotion: new Map<string, { x: number; y: number; vx: number; vy: number }>(),
    seen: new Map<string, number>(),
    jitter: [0, 0, 0, 0, 0, 0, 0],
    jitterAt: 0,
    downAt: 0,
    downX: 0,
    downY: 0,
    downKind: "none" as AimKind,
    downZapped: false,
    target: null as Aimed | null,
    aimCheckAt: 0,
    rivalSession: null as string | null,
    tearKey: "",
    tearSeen: 0,
    tearWord: 0,
    tornThrough: false,
    gripping: false,
  });
  const latest = useRef({ room, peers, hero, session, overrides, suited });
  /** What the room listeners call into (set up with the pointer handlers). */
  const actions = useRef<{ clash(f: FightEvent): void; zap(z: ZapEvent): void; shot(e: ShotEvent): void; paint(): void; refresh(): void; findTarget(): Aimed | null }>({
    clash() {},
    zap() {},
    shot() {},
    paint() {},
    refresh() {},
    findTarget: () => null,
  });
  // A coarse clock for looks that wear off (a press, a scrap, a suit-up).
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    latest.current = { ...latest.current, room, peers, hero, session, suited };
  });

  // Tap someone's cursor (or the name by it) and you go with them. The press is
  // theirs alone: it turns no page, fires no power and suits nobody up.
  const pickRef = useRef(onPick);
  useEffect(() => {
    pickRef.current = onPick;
  });
  useEffect(() => {
    const s = state.current;
    /** Whose cursor is under this point, if anyone's: the cursor and its name tag count. */
    const peerAt = (x: number, y: number): string | null => {
      let best: string | null = null;
      let bestD = Infinity;
      for (const [who, p] of s.peerScreen) {
        const el = peerEls.current.get(who);
        if (!el || el.style.opacity === "0") continue;
        const left = p.x - TIP.x - 8;
        const top = p.y - TIP.y - 8;
        if (x < left || x > left + SIZE + 76 || y < top || y > top + SIZE + 22) continue;
        const d = Math.hypot(x - p.x, y - p.y);
        if (d < bestD) {
          best = who;
          bestD = d;
        }
      }
      return best;
    };
    let pressed: { who: string; x: number; y: number; at: number } | null = null;
    let swallowClick = false;
    const down = (event: PointerEvent) => {
      if (!pickRef.current || event.button > 0) return;
      // A button or a field under someone's cursor is still yours to press.
      const under = event.target as Element | null;
      if (under?.closest?.(`${PRESSABLE}, ${TYPING}`)) return;
      const who = peerAt(event.clientX, event.clientY);
      if (!who) return;
      pressed = { who, x: event.clientX, y: event.clientY, at: event.timeStamp };
      event.stopImmediatePropagation();
      event.preventDefault();
    };
    const up = (event: PointerEvent) => {
      if (!pressed) return;
      const p = pressed;
      pressed = null;
      event.stopImmediatePropagation();
      swallowClick = true;
      window.setTimeout(() => (swallowClick = false), 400);
      if (Math.hypot(event.clientX - p.x, event.clientY - p.y) < 14) pickRef.current?.(p.who);
    };
    const click = (event: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.stopImmediatePropagation();
      event.preventDefault();
    };
    /** On a computer, a cursor you could tap says so. */
    let hovered: string | null = null;
    const hover = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const under = event.target as Element | null;
      const who = pickRef.current && !under?.closest?.(`${PRESSABLE}, ${TYPING}`) ? peerAt(event.clientX, event.clientY) : null;
      if (who === hovered) return;
      if (hovered) peerEls.current.get(hovered)?.removeAttribute("data-pick");
      hovered = who;
      if (who) peerEls.current.get(who)?.setAttribute("data-pick", "1");
    };
    window.addEventListener("pointerdown", down, { capture: true });
    window.addEventListener("pointerup", up, { capture: true });
    window.addEventListener("click", click, { capture: true });
    window.addEventListener("pointermove", hover, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", down, { capture: true });
      window.removeEventListener("pointerup", up, { capture: true });
      window.removeEventListener("click", click, { capture: true });
      window.removeEventListener("pointermove", hover);
    };
  }, []);

  const addFx = useCallback((item: Fx) => {
    setFx((list) => [...list.slice(-12), item]);
    const ms = item.kind === "word" && item.big ? FIGHT_MS : FX_MS[item.kind];
    window.setTimeout(() => setFx((list) => list.filter((f) => f.id !== item.id)), ms);
  }, []);
  const override = useCallback((who: string, o: Override) => {
    // The frame loop reads it at once; the render catches up.
    latest.current.overrides = { ...latest.current.overrides, [who]: o };
    setOverrides(latest.current.overrides);
  }, []);

  // The canvas each hero's power is drawn on.
  useEffect(() => {
    const canvas = powCanvas.current;
    if (!canvas) return;
    const p = new PowerCanvas(canvas, () => controlsOnPage().map((c) => ({ x: c.x + c.w / 2, y: c.y + c.h / 2 })));
    powers.current = p;
    const resize = () => p.resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      powers.current = null;
    };
  }, []);

  // Your hero: follow the pointer, react to what it is over, act out what it does.
  useEffect(() => {
    const s = state.current;
    const touchFirst = window.matchMedia("(pointer: coarse)").matches;
    let actTimer = 0;
    let touchTimer = 0;

    /** Suited and done suiting up: the hero is live. */
    const live = () => latest.current.suited && !(s.suitAt && performance.now() - s.suitAt < SUIT_MS);
    const heroOf = (who: string): string | null =>
      who === latest.current.session ? latest.current.hero : (latest.current.peers.find((p) => p.session === who)?.hero ?? null);
    /** What someone goes by: the name they gave, else their hero's. */
    const calledOf = (who: string): string =>
      (who === latest.current.session ? "" : latest.current.peers.find((p) => p.session === who)?.name) || heroBy(heroOf(who)).name;
    const screenOf = (who: string) => (who === latest.current.session ? { x: s.x, y: s.y } : (s.peerScreen.get(who) ?? null));

    const paint = () => {
      const el = mine.current;
      if (!el) return;
      if (s.dock) {
        el.style.transform = `translate(${s.dock.x - TIP.x}px, ${s.dock.y - TIP.y}px)`;
        return;
      }
      const o = latest.current.overrides[latest.current.session];
      const k = kickAt(o && { ...o, until: Math.min(o.until, o.at + OWN_KICK_MS) }, performance.now());
      el.style.transform = `translate(${s.x - TIP.x + k.x * OWN_KICK}px, ${s.y - TIP.y + k.y * OWN_KICK}px)`;
    };

    const place = (event: PointerEvent) => {
      const dt = event.timeStamp - s.lastMove;
      if (s.lastMove && dt > 0 && dt < 100) {
        s.vx = glide(s.vx, (event.clientX - s.x) / dt, dt);
        s.vy = glide(s.vy, (event.clientY - s.y) / dt, dt);
      }
      s.lastMove = event.timeStamp;
      s.x = event.clientX;
      s.y = event.clientY;
      paint();
      s.world = getStage()?.unproject(s.x, s.y) ?? null;
      if (s.world) latest.current.room?.move(s.world.view, s.world.x, s.world.y);
    };

    const dockAt = (field: Element) => {
      const r = field.getBoundingClientRect();
      const right = r.right + 10 + SIZE < window.innerWidth;
      s.dock = { x: right ? r.right + 8 : r.left - SIZE * 0.8, y: r.top + Math.min(r.height * 0.3, 14) };
      if (mine.current) mine.current.style.transition = "transform 380ms cubic-bezier(0.2, 1.3, 0.4, 1)";
      setDocked(true);
      paint();
    };
    const undock = () => {
      s.dock = null;
      const el = mine.current;
      if (el) {
        el.style.transition = "transform 150ms ease-out";
        window.setTimeout(() => {
          if (!s.dock && mine.current) mine.current.style.transition = "";
        }, 160);
      }
      setDocked(false);
      paint();
    };

    /** Point at something new: the HUD locks on, the hero takes its stance, the room hears. */
    const look = (aim: Aim) => {
      if (sameAim(aim, s.aim)) return;
      s.aim = aim;
      if (aim.kind === "field" && !touchFirst) dockAt(aim.el!);
      else if (s.dock) undock();
      const r = aim.el?.getBoundingClientRect();
      const huge = !!r && r.width * r.height > window.innerWidth * window.innerHeight * 0.4;
      if (LOCKED.includes(aim.kind) && !huge) {
        s.lockEl = aim.el;
        s.lockComic = false;
        setLock({ key: ++lockSeq, kind: aim.kind, label: aim.label });
      } else if (aim.kind === "comic") {
        s.lockEl = null;
        s.lockComic = true;
        setLock({ key: ++lockSeq, kind: "comic", label: getStage()?.sealedHere() ? "Pull down to tear" : heroBy(latest.current.hero).move });
      } else {
        s.lockEl = null;
        s.lockComic = false;
        setLock(null);
      }
      const base: CursorState = aim.kind === "comic" ? "aim" : aim.kind === "blocked" ? "blocked" : aim.kind === "none" || aim.kind === "field" ? "rest" : "hover";
      if (base !== s.base) latest.current.room?.act(TELL[base] ?? "idle");
      s.base = base;
      setPose((p) => (p === "act" ? p : base));
    };
    /** Look again at whatever is under the pointer (after the suit-up, say). */
    const refresh = () => {
      s.aim = NO_AIM;
      const target = document.elementFromPoint(s.x, s.y);
      look(aimAt(target, s.x, s.y, getStage()?.sheetRect() ?? null));
    };

    const act = () => {
      setPose("act");
      window.clearTimeout(actTimer);
      actTimer = window.setTimeout(() => setPose(state.current.base), 380);
    };
    const fireLock = () => replay(lockRef.current, "hero-lock-fire", 320);

    /** Your power at another hero's cursor, or theirs at yours (or two others, seen from here). */
    const zap = (z: ZapEvent) => {
      const t = performance.now();
      const to = screenOf(z.to);
      const attacker = heroOf(z.from);
      if (!to || !attacker) return;
      const from = screenOf(z.from) ?? { x: to.x - 12, y: to.y - 12 };
      const reduced = reducedMotion();
      override(z.to, { state: "hit", at: t, until: t + 560, kick: knockback(from, to, reduced ? 6 : ZAP_KICK) });
      if (reduced) return;
      addFx({ id: ++fxSeq, kind: "impact", x: to.x, y: to.y, hero: heroBy(attacker).fx, size: 96 });
      addFx({ id: ++fxSeq, kind: "word", x: to.x + 18, y: to.y - SIZE, text: heroBy(attacker).sfx });
    };
    /** A press on (or right by) another hero's tip zaps them. */
    const zapNear = (x: number, y: number) => {
      let best: string | null = null;
      let bestD = ZAP_PX;
      for (const [who, p] of s.peerScreen) {
        const peer = latest.current.peers.find((q) => q.session === who);
        if (!peer?.suited) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) {
          best = who;
          bestD = d;
        }
      }
      if (!best) return false;
      const t = performance.now();
      if (t - (s.zapped.get(best) ?? 0) < ZAP_COOLDOWN_MS) return true;
      s.zapped.set(best, t);
      const event = { from: latest.current.session, to: best };
      zap(event);
      latest.current.room?.zap(event);
      act();
      return true;
    };

    /** Two heroes touched: the winner flexes, the loser is thrown and seeing stars. */
    const clash = (f: FightEvent) => {
      const t = performance.now();
      const loser = f.winner === f.a ? f.b : f.a;
      const wp = screenOf(f.winner);
      const lp = screenOf(loser);
      const reduced = reducedMotion();
      override(f.winner, { state: "win", at: t, until: t + FIGHT_MS + 900, kick: { x: 0, y: 0 } });
      override(loser, { state: "ko", at: t, until: t + FIGHT_MS + 1600, kick: wp && lp ? knockback(wp, lp, reduced ? 8 : 80) : { x: reduced ? 8 : 70, y: 0 } });
      if (reduced) return;
      const mid = wp && lp ? { x: (wp.x + lp.x) / 2, y: (wp.y + lp.y) / 2 } : (wp ?? lp);
      if (!mid) return;
      const winnerHero = heroOf(f.winner) ?? "volt";
      addFx({ id: ++fxSeq, kind: "clash", x: mid.x, y: mid.y, a: winnerHero, b: heroOf(loser) ?? "volt" });
      // The one who announced it picked the word, so every screen letters the same one.
      const word = WORDS[(typeof f.w === "number" ? Math.abs(Math.floor(f.w)) : 0) % WORDS.length];
      addFx({ id: ++fxSeq, kind: "word", x: mid.x - 34, y: mid.y - 78, text: word, big: true, caption: `${calledOf(f.winner)} wins` });
      root.current?.animate(SHAKE, { duration: 380, easing: "ease-out" });
    };
    /** What a shot from here would go for: another hero in reach first, else the nearest control. */
    const findTarget = (): Aimed | null => {
      const t = performance.now();
      const heroes: { id: string; x: number; y: number }[] = [];
      for (const [who, p] of s.peerScreen) {
        const peer = latest.current.peers.find((q) => q.session === who);
        if (peer?.suited && !suiting(peer.suitAt, t)) heroes.push({ id: who, ...p });
      }
      const controls = controlsOnPage();
      const target = pickTarget({ x: s.x, y: s.y }, heroes, controls);
      if (!target) return null;
      return target.kind === "peer" ? { x: target.x, y: target.y, peer: heroes[target.index].id } : { x: target.x, y: target.y, el: controls[target.index].el };
    };
    /** A tap on nothing in particular: the hero fires its power at what it is aiming at. */
    const fire = () => {
      const t = performance.now();
      const key = latest.current.hero;
      const h = heroBy(key).fx;
      const me = latest.current.session;
      act();
      latest.current.room?.act("click");
      const target = findTarget();
      if (!target) {
        if (!reducedMotion()) addFx({ id: ++fxSeq, kind: "impact", x: s.x, y: s.y, hero: h, size: 52 });
        return;
      }
      const from = { x: s.x, y: s.y };
      const ms = shotMs(Math.hypot(target.x - from.x, target.y - from.y));
      if (!reducedMotion()) powers.current?.shoot(h, from, target, ms, t);
      const stage = getStage();
      const a = stage?.unproject(from.x, from.y);
      const b = stage?.unproject(target.x, target.y);
      if (a && b) latest.current.room?.shot({ s: me, h: key, a: { v: a.view, x: a.x, y: a.y }, b: { v: b.view, x: b.x, y: b.y } });
      window.setTimeout(() => {
        if (target.peer) {
          const event = { from: me, to: target.peer };
          zap(event);
          latest.current.room?.zap(event);
          return;
        }
        if (!reducedMotion()) addFx({ id: ++fxSeq, kind: "impact", x: target.x, y: target.y, hero: h, size: 84 });
        if (target.el?.isConnected) hitElement(target.el, h);
      }, ms);
    };
    /** Someone else's shot, crossing your screen. */
    const shot = (e: ShotEvent) => {
      const stage = getStage();
      const a = stage?.project(e.a.v, e.a.x, e.a.y);
      const b = stage?.project(e.b.v, e.b.x, e.b.y);
      if (!a || !b || reducedMotion()) return;
      const ms = shotMs(Math.hypot(b.x - a.x, b.y - a.y));
      const h = heroBy(e.h).fx;
      powers.current?.shoot(h, a, b, ms, performance.now());
      window.setTimeout(() => addFx({ id: ++fxSeq, kind: "impact", x: b.x, y: b.y, hero: h, size: 70 }), ms);
    };
    actions.current = { clash, zap, shot, paint, refresh, findTarget };

    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" && !s.down) return;
      setShown(true);
      place(event);
      const aim = aimAt(event.target as Element | null, event.clientX, event.clientY, getStage()?.sheetRect() ?? null);
      setTyping(aim.kind === "field");
      if (live()) look(aim);
    };
    const down = (event: PointerEvent) => {
      s.down = true;
      s.downAt = event.timeStamp;
      s.downX = event.clientX;
      s.downY = event.clientY;
      s.downKind = "none";
      s.downZapped = false;
      setShown(true);
      place(event);
      window.clearTimeout(touchTimer);
      // The press that suits you up (and any while the suit goes on) is only that.
      if (!live()) {
        s.downKind = "field";
        return;
      }
      const aim = aimAt(event.target as Element | null, event.clientX, event.clientY, getStage()?.sheetRect() ?? null);
      s.downKind = aim.kind;
      look(aim);
      if (zapNear(event.clientX, event.clientY)) {
        s.downZapped = true;
        return;
      }
      const h = heroBy(latest.current.hero).fx;
      if (aim.kind === "press" || aim.kind === "toggle" || aim.kind === "link") {
        // Pressing a control: the hero's power lands on it, and it takes the hit its own way.
        act();
        latest.current.room?.act("click");
        fireLock();
        if (aim.el) hitElement(aim.el, h);
        if (!reducedMotion()) addFx({ id: ++fxSeq, kind: "impact", x: event.clientX, y: event.clientY, hero: h, size: 84 });
        return;
      }
      // Switched off: the hero shakes its head.
      if (aim.kind === "blocked") replay(mine.current, "hero-nope", 440);
    };
    const up = (event: PointerEvent) => {
      const tap = s.down && event.timeStamp - s.downAt < TAP_MS && Math.hypot(event.clientX - s.downX, event.clientY - s.downY) < TAP_PX;
      s.down = false;
      place(event);
      if (tap && !s.downZapped && s.downKind === "none" && live()) fire();
      // A finger has no hover: let go, and the HUD lets go too.
      if (event.pointerType === "touch") {
        touchTimer = window.setTimeout(() => {
          if (s.down) return;
          s.aim = NO_AIM;
          s.lockEl = null;
          s.lockComic = false;
          setLock(null);
          s.base = "rest";
          setPose("rest");
        }, 650);
      }
    };
    const leave = () => {
      if (!touchFirst) setShown(false);
    };
    const key = () => {
      if (s.dock) replay(mine.current, "hero-typing", 160);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    document.addEventListener("pointerleave", leave);

    // The page says when a power fires on the comic or the suit goes on; the hero acts it out.
    const power = () => {
      act();
      latest.current.room?.act("click");
      fireLock();
      const h = heroBy(latest.current.hero);
      if (!reducedMotion()) addFx({ id: ++fxSeq, kind: "impact", x: s.x, y: s.y, hero: h.fx, size: 130 });
      addFx({ id: ++fxSeq, kind: "word", x: s.x + 22, y: s.y - SIZE, text: h.sfx });
    };
    const suit = () => {
      const t = performance.now();
      s.suitAt = t;
      setSuitAt(t);
      // Who you are, lettered once the suit is on: heroes are dealt, so this is the introduction.
      window.setTimeout(() => {
        addFx({ id: ++fxSeq, kind: "title", x: Math.min(s.x + 26, window.innerWidth - 230), y: Math.max(s.y - 78, 8), hero: latest.current.hero });
      }, SUIT_NAME_AT);
      window.setTimeout(() => {
        s.suitAt = 0;
        setSuitAt(0);
        if (!touchFirst) refresh();
      }, SUIT_MS);
    };
    /** A new hero is yours (you made a comic, or picked another): it is lettered where you are. */
    const renamed = () => {
      if (!latest.current.suited || s.x < 0) return;
      act();
      window.setTimeout(() => {
        addFx({ id: ++fxSeq, kind: "title", x: Math.min(s.x + 26, window.innerWidth - 230), y: Math.max(s.y - 78, 8), hero: latest.current.hero });
      }, 60);
    };
    window.addEventListener("hero-power", power);
    window.addEventListener("hero-suit", suit);
    window.addEventListener("hero-new", renamed);
    return () => {
      window.removeEventListener("hero-power", power);
      window.removeEventListener("hero-suit", suit);
      window.removeEventListener("hero-new", renamed);
      window.clearTimeout(actTimer);
      window.clearTimeout(touchTimer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
      document.removeEventListener("pointerleave", leave);
    };
  }, [getStage, addFx, override]);

  // Scraps and zaps from the room: whoever is first in a pair announces a scrap; everyone plays it.
  useEffect(() => {
    if (!room) return;
    const stopFight = room.onFight((f) => actions.current.clash(f));
    const stopZap = room.onZap((z) => actions.current.zap(z));
    const stopShot = room.onShot((e) => actions.current.shot(e));
    return () => {
      stopFight();
      stopZap();
      stopShot();
    };
  }, [room]);

  // A tug over a page, settled on this screen and the other alike: play it as a scrap.
  useEffect(() => {
    const scrap = (event: Event) => {
      const detail = (event as CustomEvent<FightEvent>).detail;
      if (detail?.a && detail.b && detail.winner) actions.current.clash(detail);
    };
    window.addEventListener("hero-scrap", scrap);
    return () => window.removeEventListener("hero-scrap", scrap);
  }, []);

  // Standing still is still being here: repeat where your hero is every couple of seconds.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const w = state.current.world;
      if (w) latest.current.room?.move(w.view, w.x, w.y);
    }, 2000);
    return () => window.clearInterval(timer);
  }, []);

  // Every frame: speed and lean, the HUD on its target, the others where they are, and who is squaring up.
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const coarseNow = window.matchMedia("(pointer: coarse)").matches;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const t = performance.now();
      const dt = Math.min(64, t - last);
      last = t;
      const s = state.current;
      const { room: r, peers: list, hero: myHero, session: me, overrides: over, suited: mySuit } = latest.current;
      const stage = getStage();

      // Your cursor: the lean and the thrust settle when you stop.
      if (t - s.lastMove > 50) {
        s.vx = glide(s.vx, 0, dt);
        s.vy = glide(s.vy, 0, dt);
      }
      if (mine.current) setMotion(mine.current, s.vx, s.vy);
      actions.current.paint();
      const pow = powers.current;
      const myFx = heroBy(myHero).fx;
      const meLive = mySuit && !(s.suitAt && t - s.suitAt < SUIT_MS);
      // Your power trailing you; a hard stop lands (Brick's shakes the place).
      if (pow && s.x > -50 && pow.move("me", myFx, s.x, s.y, t, meLive && !s.dock) && myFx === "brick" && !reducedMotion()) {
        root.current?.animate(THUD, { duration: 220, easing: "ease-out" });
      }
      // Standing still on nothing in particular, the hero aims at what a tap would hit.
      if (t - s.aimCheckAt > 90) {
        s.aimCheckAt = t;
        const still = Math.hypot(s.vx, s.vy) < 0.25;
        s.target = meLive && !coarseNow && still && !s.dock && !s.down && s.aim.kind === "none" ? actions.current.findTarget() : null;
      }
      pow?.aim(myFx, { x: s.x, y: s.y }, s.target, t);

      // A bag tearing: scraps fly off its tip as the tear runs, lettered as it goes; pulling it, your hero strains.
      const tearing = stage?.tearState() ?? null;
      if (tearing && tearing.key !== s.tearKey) {
        // A different comic's bag (or a new tear): pick up from where it is, lettering the first rip.
        s.tearKey = tearing.key;
        s.tearSeen = tearing.tear;
        s.tearWord = tearing.tear < 0.05 ? 1 : 0;
      }
      if (tearing) {
        const grew = tearing.tear - s.tearSeen;
        if (grew > 0.004 && !reducedMotion()) {
          pow?.shred(tearing.tip.x, tearing.tip.y, Math.min(6, 1 + Math.round(grew * 40)), t, s.tearSeen < 0.12);
          s.tearWord += grew;
          if (s.tearWord > 0.34) {
            s.tearWord = 0;
            addFx({ id: ++fxSeq, kind: "word", x: tearing.tip.x + 16, y: tearing.tip.y - 30, text: "RRRIP!" });
          }
        }
        if (tearing.tear > 0.97 && !s.tornThrough) {
          s.tornThrough = true;
          if (!reducedMotion()) {
            pow?.shred(tearing.tip.x, tearing.tip.y, 16, t);
            addFx({ id: ++fxSeq, kind: "word", x: tearing.tip.x - 44, y: tearing.tip.y - 70, text: "RIIIP!", big: true });
          }
        }
        s.tearSeen = Math.max(s.tearSeen, tearing.tear);
      } else if (s.tearKey) {
        s.tearKey = "";
        s.tearSeen = 0;
        s.tearWord = 0;
        s.tornThrough = false;
        // Out of its bag: look at it afresh (the HUD reads its power now, not "pull down to tear").
        if (meLive && !coarseNow) actions.current.refresh();
      }
      const gripping = !!tearing?.held;
      if (gripping !== s.gripping) {
        s.gripping = gripping;
        setGrip(gripping);
      }

      // The HUD stays on what it locked on to, wherever that goes.
      const lockEl = lockRef.current;
      if (lockEl) {
        const rect = s.lockComic ? (stage?.sheetRect() ?? null) : s.lockEl?.isConnected ? s.lockEl.getBoundingClientRect() : null;
        if (rect) {
          const pad = s.lockComic ? 8 : 5;
          lockEl.style.opacity = "1";
          lockEl.style.transform = `translate(${rect.left - pad}px, ${rect.top - pad}px)`;
          lockEl.style.width = `${rect.width + pad * 2}px`;
          lockEl.style.height = `${rect.height + pad * 2}px`;
          lockEl.dataset.below = rect.top < 34 ? "1" : "0";
          lockEl.dataset.end = rect.left + 180 > window.innerWidth ? "1" : "0";
        } else lockEl.style.opacity = "0";
      }

      let rival: { session: string; r: number; x: number; y: number; hero: string } | null = null;
      const here = new Set<string>();
      for (const peer of list) {
        here.add(peer.session);
        const el = peerEls.current.get(peer.session);
        if (!el || !stage) continue;
        const at = peer.track.at(t);
        const screen = at && !peer.track.stale(t) ? stage.project(peer.view, at.x, at.y) : null;
        if (!screen) {
          el.style.opacity = "0";
          s.peerScreen.delete(peer.session);
          continue;
        }
        const k = kickAt(over[peer.session], t);
        const x = screen.x + k.x;
        const y = screen.y + k.y;
        el.style.opacity = "1";
        el.style.transform = `translate(${x - TIP.x}px, ${y - TIP.y}px)`;
        s.peerScreen.set(peer.session, { x, y });
        const m = s.peerMotion.get(peer.session) ?? { x: screen.x, y: screen.y, vx: 0, vy: 0 };
        m.vx = glide(m.vx, (screen.x - m.x) / Math.max(dt, 1), dt);
        m.vy = glide(m.vy, (screen.y - m.y) / Math.max(dt, 1), dt);
        m.x = screen.x;
        m.y = screen.y;
        s.peerMotion.set(peer.session, m);
        setMotion(el, m.vx, m.vy);
        const peerLive = peer.suited && !suiting(peer.suitAt, t);
        pow?.move(peer.session, heroBy(peer.hero).fx, x, y, t, peerLive);
        // Someone new: they warp in.
        if (!s.seen.has(peer.session)) {
          s.seen.set(peer.session, t);
          replay(el, "hero-arrive", 720);
          if (!reducedMotion()) addFx({ id: ++fxSeq, kind: "warp", x, y, hero: peer.hero });
        }
        // Squaring up: only suited heroes, on the same view.
        let squared = 0;
        if (meLive && peerLive && s.world && peer.view === s.world.view && at) {
          const d = Math.hypot(at.x - s.world.x, at.y - s.world.y);
          squared = rivalry(d);
          if (squared > (rival?.r ?? 0)) rival = { session: peer.session, r: squared, x, y, hero: peer.hero };
          // Touching heroes scrap, measured on the stage so every screen agrees.
          const lastFight = s.cooldown.get(peer.session) ?? 0;
          if (r && d < REACH_WORLD && fightSender(me, peer.session) && t - lastFight > FIGHT_COOLDOWN_MS) {
            s.cooldown.set(peer.session, t);
            const side = fightOutcome(myHero, peer.hero, Math.random());
            const event = { a: me, b: peer.session, winner: side === "a" ? me : peer.session, w: Math.floor(Math.random() * WORDS.length) };
            r.fight(event);
            // The sender plays it too: broadcasts do not echo back.
            actions.current.clash(event);
          }
        }
        // Someone who gave a name keeps it by their cursor; a hero's own name shows when it matters.
        el.dataset.tag = peer.name || t - (s.seen.get(peer.session) ?? t) < 3200 || suiting(peer.suitAt, t) || squared > 0.3 ? "1" : "0";
        el.style.setProperty("--rival", squared.toFixed(2));
        el.classList.toggle("hero-rival", squared > 0.04);
        // Sovereign close by: the other hero trembles.
        el.classList.toggle("hero-dread", myHero === "sovereign" && squared > 0.15);
      }
      for (const who of [...s.seen.keys()]) {
        if (here.has(who)) continue;
        s.seen.delete(who);
        s.peerScreen.delete(who);
        s.peerMotion.delete(who);
        pow?.forget(who);
      }
      // Shade takes the shape of whoever it squares up to.
      const close = rival && rival.r > 0.3 ? rival : null;
      if ((close?.session ?? null) !== s.rivalSession) {
        s.rivalSession = close?.session ?? null;
        setRival(close ? { session: close.session, hero: close.hero } : null);
      }
      pow?.draw(t);

      // The arc between you and the hero you are squaring up to.
      const glow = arcGlow.current;
      const core = arcCore.current;
      const vs = vsRef.current;
      if (!glow || !core || !vs) return;
      if (!rival || rival.r < 0.02) {
        glow.style.opacity = "0";
        core.style.opacity = "0";
        vs.style.opacity = "0";
        mine.current?.classList.remove("hero-rival", "hero-dread");
        return;
      }
      if (t - s.jitterAt > 50) {
        s.jitterAt = t;
        s.jitter = s.jitter.map(() => Math.random() * 2 - 1);
      }
      const a = { x: s.x, y: s.y };
      const b = { x: rival.x, y: rival.y };
      const d = arcPath(a, b, s.jitter, 4 + rival.r * 6);
      glow.setAttribute("d", d);
      core.setAttribute("d", d);
      const grad = arcGrad.current;
      if (grad) {
        grad.setAttribute("x1", `${a.x}`);
        grad.setAttribute("y1", `${a.y}`);
        grad.setAttribute("x2", `${b.x}`);
        grad.setAttribute("y2", `${b.y}`);
        const stops = grad.querySelectorAll("stop");
        stops[0]?.setAttribute("stop-color", glowOf(heroBy(myHero)));
        stops[1]?.setAttribute("stop-color", glowOf(heroBy(rival.hero)));
      }
      glow.style.opacity = (rival.r * 0.85).toFixed(2);
      core.style.opacity = Math.min(1, rival.r * 1.3).toFixed(2);
      const show = Math.max(0, (rival.r - 0.4) / 0.6);
      vs.style.opacity = show.toFixed(2);
      vs.style.transform = `translate(${(a.x + b.x) / 2}px, ${(a.y + b.y) / 2}px) translate(-50%, -50%) scale(${(0.6 + show * 0.6).toFixed(2)}) rotate(-8deg)`;
      if (mine.current) {
        mine.current.style.setProperty("--rival", rival.r.toFixed(2));
        mine.current.classList.add("hero-rival");
        mine.current.classList.toggle("hero-dread", rival.hero === "sovereign" && rival.r > 0.15);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [getStage, addFx]);

  const myOverride = overrides[session];
  const lastGuise = useRef<string | undefined>(undefined);
  const myState: CursorState = suitAt ? "suit" : !suited ? "dormant" : myOverride && myOverride.until > now ? myOverride.state : grip ? "grip" : pose;
  const me = heroBy(hero);
  // Shade's disguises: whoever it squares up to, or an ordinary hand over a control. A press lets the mask slip.
  const calm = (look: CursorState) => look === "rest" || look === "hover" || look === "aim" || look === "blocked" || look === "move";
  const myGuise = hero === "shade" && calm(myState) ? (rival ? rival.hero : myState === "hover" ? "hand" : undefined) : undefined;
  // Each change of shape goes off in a puff of smoke.
  useEffect(() => {
    if (lastGuise.current !== myGuise && hero === "shade" && suited) powers.current?.puff("shade", state.current.x, state.current.y, performance.now());
    lastGuise.current = myGuise;
  }, [myGuise, hero, suited]);
  // Before the suit, the dormant arrow steps aside for the text caret; once suited it docks beside the field.
  const visible = shown && (suited || !coarse) && !(typing && (!suited || coarse));

  return (
    <div ref={root} className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden>
      <canvas ref={powCanvas} className="hero-powers" />
      <svg className="hero-arcs">
        <defs>
          <linearGradient id="hero-arc" ref={arcGrad} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={glowOf(me)} />
            <stop offset="1" stopColor={glowOf(me)} />
          </linearGradient>
        </defs>
        <path ref={arcGlow} className="hero-arc-glow" stroke="url(#hero-arc)" />
        <path ref={arcCore} className="hero-arc-core" />
      </svg>
      <span ref={vsRef} className="hero-vs">
        VS
      </span>
      {lock && !grip && (
        <div
          ref={lockRef}
          key={lock.key}
          className={`hero-lock hero-lock-${lock.kind}`}
          style={{ ["--glow" as string]: glowOf(me), ["--n" as string]: Math.max(1, lock.label.length) } as CSSProperties}
        >
          <i />
          <i />
          <i />
          <i />
          {lock.label && <span className="hero-lock-label">{lock.label}</span>}
        </div>
      )}
      {peers.map((peer) => {
        const o = overrides[peer.session];
        const h = heroBy(peer.hero);
        const look: CursorState = !peer.suited
          ? "dormant"
          : suiting(peer.suitAt, now)
            ? "suit"
            : o && o.until > now
              ? o.state
              : now - peer.clickAt < 420
                ? "act"
                : (PEER_STATE[peer.pose] ?? "rest");
        return (
          <div
            key={peer.session}
            ref={(el) => {
              if (el) peerEls.current.set(peer.session, el);
              else peerEls.current.delete(peer.session);
            }}
            className="hero-peer absolute top-0 left-0 opacity-0 transition-opacity duration-300 will-change-transform"
            style={{ transformOrigin: `${TIP.x}px ${TIP.y}px`, ["--glow" as string]: glowOf(h) } as CSSProperties}
          >
            <SuperCursor
              hero={peer.hero}
              state={look}
              size={SIZE}
              guise={peer.hero === "shade" && calm(look) ? (rival?.session === peer.session ? hero : look === "hover" ? "hand" : undefined) : undefined}
            />
            <span className={`hero-tag ${peer.name ? "hero-tag-named" : ""}`}>{peer.name || h.name}</span>
            {onPick && <span className="hero-go">Go with</span>}
          </div>
        );
      })}
      <div
        ref={mine}
        className={`hero-mine absolute top-0 left-0 will-change-transform ${docked ? "hero-docked" : ""} ${visible ? "opacity-100" : "opacity-0"}`}
        style={{ transformOrigin: `${TIP.x}px ${TIP.y}px` }}
      >
        <SuperCursor hero={hero} state={myState} size={SIZE} guise={myGuise} />
        {!coarse && !suited && (
          <span className="hero-hint" style={{ left: SIZE * 0.72, top: SIZE * 0.62 }}>
            Click to suit up
          </span>
        )}
      </div>
      {coarse && !suited && hint && (
        <div className="hero-hint-pill">
          <SuperCursor hero={hero} size={22} badge />
          <span>Tap to suit up</span>
        </div>
      )}
      {fx.map((f) => {
        switch (f.kind) {
          case "word":
            return (
              <span key={f.id} className={`hero-sfx absolute ${f.big ? "text-[44px] text-[#ffd400]" : "text-[22px] text-paper"}`} style={{ left: f.x, top: f.y }}>
                {f.text}
                {f.caption && <span className="hero-sfx-caption">{f.caption}</span>}
              </span>
            );
          case "title": {
            const h = heroBy(f.hero);
            return (
              <span key={f.id} className="hero-title" style={{ left: f.x, top: f.y, color: h.ink, ["--glow" as string]: glowOf(h) } as CSSProperties}>
                <span className="hero-title-name">{h.name}!</span>
                <span className="hero-title-move" style={{ ["--n" as string]: h.move.length } as CSSProperties}>
                  {h.move}
                </span>
              </span>
            );
          }
          case "impact":
            return (
              <span key={f.id} className="absolute" style={{ left: f.x, top: f.y }}>
                <Impact hero={f.hero} size={f.size} />
              </span>
            );
          case "clash":
            return (
              <span key={f.id} className="absolute" style={{ left: f.x, top: f.y }}>
                <Clash a={f.a} b={f.b} />
              </span>
            );
          case "warp":
            return (
              <span key={f.id} className="absolute" style={{ left: f.x, top: f.y }}>
                <Warp hero={f.hero} />
              </span>
            );
        }
      })}
    </div>
  );
}
