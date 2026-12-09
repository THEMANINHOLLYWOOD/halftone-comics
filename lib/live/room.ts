"use client";

// A live room on Supabase Realtime: who is here and where their heroes are.
// People say who they are to each other directly (broadcast), which is
// immediate; the room's own list of who is here (presence) runs seconds
// behind, and is what tells us someone has gone. Nothing is stored; if the
// service refuses or limits us, the room goes quiet.

import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../session";
import { sendRate } from "./budget";
import type { Track } from "./interp";
import { keepPeer } from "./party";
import { mergePeer, type PeerMeta } from "./peer";
import { Trailing } from "./throttle";
import { roomName } from "./topic";
import type { View } from "./view";

export type Place = "shelf" | `comic:${string}`;
/** What someone's hero is doing, as they tell the room: what it is over, or a press ("click"). */
export type PeerPose = "idle" | "move" | "hover" | "aim" | "blocked" | "drag" | "click";

export interface Me {
  session: string;
  /** A hero of the cast, or one forged for them ("x:<seed>"). */
  hero: string;
  input: "mouse" | "touch";
  /** Dormant until their first press; everyone sees the suit go on. */
  suited: boolean;
  /** The name they gave ("" shows their hero's). */
  name: string;
  /** Whose screens theirs is linked with ("": nobody's). */
  party: string;
}

export interface Peer {
  session: string;
  hero: string;
  input: "mouse" | "touch";
  suited: boolean;
  /** When we saw them suit up (0 if they were suited when we met). */
  suitAt: number;
  name: string;
  party: string;
  /** How fresh what we know of them is (see PeerMeta.rev). */
  rev: number;
  /** What they are looking at, once they have said. */
  at: View | null;
  /** When we last heard from them directly (0: only the room's list has named them). */
  heard: number;
  view: string;
  track: Track;
  pose: PeerPose;
  poseAt: number;
  /** When they last pressed something. */
  clickAt: number;
}

export interface FightEvent {
  a: string;
  b: string;
  winner: string;
  /** Which word is lettered over it, so every screen letters the same one. */
  w?: number;
}

/** One hero firing their power at another's cursor. */
export interface ZapEvent {
  from: string;
  to: string;
}

/**
 * What people tell each other as it happens. Everything with a `g` is between
 * people whose screens are linked (a party) and nobody else's business. view:
 * the party's view (which comic, which page), numbered so the latest wins.
 * hello: someone who just linked, asking for it. pull: a page being pulled
 * over (null: let go). tear: a bag being torn, this far. link: `s` asks `to`
 * to link screens, into party `g`. linked: the answer. comic: someone changed
 * this comic (new words, a redraw, pages added), so everyone looks again.
 */
export interface Relays {
  view: { s: string; v: number; view: View; g?: string };
  hello: { s: string; g?: string };
  pull: { s: string; leaf: number; dir: 1 | -1; tip: number | null; g?: string };
  tear: { s: string; key: string; p: number; g?: string };
  link: { s: string; to: string; g: string };
  linked: { s: string; to: string; g: string; ok: boolean };
  comic: { s: string; id: string; gone?: boolean };
}
const RELAYS: (keyof Relays)[] = ["view", "hello", "pull", "tear", "link", "linked", "comic"];

/** A shot fired across the stage (at a control, or another hero): from a to b, in stage places. */
export interface ShotEvent {
  s: string;
  /** The hero firing (a cast id or a forged key). */
  h: string;
  a: { v: string; x: number; y: number };
  b: { v: string; x: number; y: number };
}

const MAX_PEERS = 20;
/** Asking everyone who they are, at most this often. */
const ASK_MS = 2000;

function isView(v: unknown): v is View {
  const view = v as View | null;
  return !!view && typeof view === "object" && (view.comic === null || typeof view.comic === "string") && (view.reading === null || typeof view.reading === "string") && typeof view.leaf === "number";
}

export class Room {
  peers = new Map<string, Peer>();
  down = false;
  private channel: RealtimeChannel | null = null;
  /** Who the room's own list names right now. */
  private present = new Set<string>();
  private rev = 1;
  private at: View | null = null;
  private lastMove: { v: string; x: number; y: number } | null = null;
  private askedAt = -1e9;
  private sweep = 0;
  /** Positions, throttled to the room's budget; the last one always goes out. */
  private moves = new Trailing<{ v: string; x: number; y: number }>((p) => {
    if (this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "move", payload: { s: this.me.session, ...p } });
  });
  /** Who you are and what you are looking at, said directly: a burst of changes goes out once. */
  private whos = new Trailing<null>(() => this.sayWho(false));
  private answering = 0;
  private fightListeners = new Set<(fight: FightEvent) => void>();
  private zapListeners = new Set<(zap: ZapEvent) => void>();
  private shotListeners = new Set<(shot: ShotEvent) => void>();
  private relayListeners = new Map<keyof Relays, Set<(payload: never) => void>>();
  private changeListeners = new Set<() => void>();

  constructor(
    readonly place: Place,
    private me: Me,
  ) {
    void this.start();
  }

  private left = false;

  private async start() {
    const sb = supabase();
    const me = this.me;
    const place = this.place;
    if (!sb) {
      this.down = true;
      return;
    }
    // A channel for this place may still be closing from a moment ago: let it finish first,
    // or the client hands back that old, already-subscribed channel.
    const name = roomName(place, window.location.hostname, process.env.NODE_ENV !== "production");
    const topic = `realtime:${name}`;
    for (const old of sb.getChannels().filter((c) => c.topic === topic)) await sb.removeChannel(old);
    if (this.left) return;
    const channel = sb.channel(name, {
      config: { presence: { key: me.session }, broadcast: { self: false } },
    });
    channel
      .on("presence", { event: "sync" }, () => this.syncPresence())
      .on("broadcast", { event: "who" }, ({ payload }) => this.hearWho(payload))
      .on("broadcast", { event: "move" }, ({ payload }) => {
        const peer = this.peers.get(payload?.s);
        if (typeof payload?.x !== "number" || typeof payload.y !== "number") return;
        // Someone we have not met is moving: ask who is here.
        if (!peer) return this.ask();
        const now = performance.now();
        peer.heard = now;
        const view = String(payload.v ?? "");
        if (view !== peer.view) peer.track.reset();
        peer.view = view;
        peer.track.push(payload.x, payload.y, now);
      })
      .on("broadcast", { event: "act" }, ({ payload }) => {
        const peer = this.peers.get(payload?.s);
        if (!peer) return;
        peer.heard = performance.now();
        if (payload.p === "click") peer.clickAt = performance.now();
        else {
          peer.pose = payload.p as PeerPose;
          peer.poseAt = performance.now();
        }
        this.emitChange();
      })
      .on("broadcast", { event: "fight" }, ({ payload }) => {
        if (payload?.a && payload?.b && payload?.winner) for (const listener of this.fightListeners) listener(payload as FightEvent);
      })
      .on("broadcast", { event: "zap" }, ({ payload }) => {
        if (typeof payload?.from === "string" && typeof payload?.to === "string") for (const listener of this.zapListeners) listener(payload as ZapEvent);
      })
      .on("broadcast", { event: "relay" }, ({ payload }) => {
        const kind = payload?.k as keyof Relays;
        if (!RELAYS.includes(kind) || typeof payload?.d?.s !== "string" || payload.d.s === this.me.session) return;
        for (const listener of this.relayListeners.get(kind) ?? []) (listener as (d: unknown) => void)(payload.d);
      })
      .on("broadcast", { event: "shot" }, ({ payload }) => {
        if (payload?.a && payload?.b && typeof payload.h === "string" && this.peers.has(payload.s)) for (const listener of this.shotListeners) listener(payload as ShotEvent);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          // Back after a blip: live again.
          this.down = false;
          void channel.track(this.meta());
          // New here (or back): say who you are, and ask the same of everyone.
          this.sayWho(true);
          this.emitChange();
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          this.down = true;
          this.emitChange();
        }
      });
    this.channel = channel;
    // Those who went quiet without the room's list ever naming them.
    this.sweep = window.setInterval(() => this.forget(), 3000);
  }

  private syncPresence() {
    const state = this.channel?.presenceState<PeerMeta>() ?? {};
    const seen = new Set<string>();
    const now = performance.now();
    for (const [session, metas] of Object.entries(state)) {
      if (session === this.me.session || seen.size >= MAX_PEERS) continue;
      const meta = metas[metas.length - 1];
      if (!meta) continue;
      seen.add(session);
      this.peers.set(session, mergePeer(this.peers.get(session), session, meta, now));
    }
    this.present = seen;
    this.forget(true);
  }

  /** Drop whoever the room no longer lists and we have not heard from lately. */
  private forget(changed = false) {
    const now = performance.now();
    for (const [session, peer] of [...this.peers]) {
      if (keepPeer(this.present.has(session), peer.heard, now)) continue;
      this.peers.delete(session);
      changed = true;
    }
    if (changed) this.emitChange();
  }

  /** Someone said who they are (and maybe asked who we are). */
  private hearWho(payload: Record<string, unknown> | undefined) {
    const session = payload?.s;
    if (typeof session !== "string" || !session || session === this.me.session) return;
    const known = this.peers.get(session);
    if (!known && this.peers.size >= MAX_PEERS) return;
    const now = performance.now();
    const input = payload!.input === "touch" ? "touch" : "mouse";
    const peer = mergePeer(known, session, { ...(payload as unknown as PeerMeta), input }, now);
    peer.heard = now;
    if (isView(payload!.at)) peer.at = payload!.at;
    if (typeof payload!.x === "number" && typeof payload!.y === "number") {
      peer.view = String(payload!.v ?? "");
      // Only to place someone we cannot place yet: where they are now comes with their moves.
      if (peer.track.stale(now)) peer.track.push(payload!.x, payload!.y, now);
    }
    this.peers.set(session, peer);
    // Answer, a little apart from everyone else answering.
    if (payload!.ask && !this.answering) {
      this.answering = window.setTimeout(() => {
        this.answering = 0;
        this.sayWho(false);
      }, 60 + Math.random() * 240);
    }
    this.emitChange();
  }

  private sayWho(ask: boolean) {
    if (this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "who", payload: { s: this.me.session, ...this.meta(), at: this.at, ...(this.lastMove ?? {}), ...(ask ? { ask: true } : {}) } });
  }

  private ask() {
    const now = performance.now();
    if (now - this.askedAt < ASK_MS) return;
    this.askedAt = now;
    this.sayWho(true);
  }

  /** What you are looking at changed: say so (others can come to it, and see it by your name). */
  look(view: View) {
    this.at = view;
    if (this.people > 1) this.whos.push(null, 250);
  }

  /** Everyone here, you included. */
  get people(): number {
    return this.peers.size + 1;
  }

  /** Where your hero is: sent only when someone else is here, and less often as the room fills. */
  move(view: string, x: number, y: number) {
    this.lastMove = { v: view, x: +x.toFixed(4), y: +y.toFixed(4) };
    const rate = sendRate(this.people);
    if (!rate || this.down || !this.channel) return;
    this.moves.push(this.lastMove, 1000 / rate);
  }

  act(pose: PeerPose) {
    if (this.people < 2 || this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "act", payload: { s: this.me.session, p: pose } });
  }

  fight(event: FightEvent) {
    if (this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "fight", payload: event });
  }

  zap(event: ZapEvent) {
    if (this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "zap", payload: event });
  }

  shot(event: ShotEvent) {
    if (this.people < 2 || this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "shot", payload: event });
  }

  /** Tell everyone else in the room (a view, a pull, a tear, an invitation...). */
  relay<K extends keyof Relays>(kind: K, data: Relays[K]) {
    if (this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "relay", payload: { k: kind, d: data } });
  }

  onRelay<K extends keyof Relays>(kind: K, listener: (data: Relays[K]) => void): () => void {
    let set = this.relayListeners.get(kind);
    if (!set) {
      set = new Set();
      this.relayListeners.set(kind, set);
    }
    set.add(listener as (payload: never) => void);
    return () => set.delete(listener as (payload: never) => void);
  }

  private meta(): PeerMeta {
    return { hero: this.me.hero, input: this.me.input, suited: this.me.suited, name: this.me.name, party: this.me.party, rev: this.rev };
  }

  /** Who you are changed (your hero, your name, your suit went on, who you are linked with): tell the room. */
  update(me: Me) {
    const now = this.me;
    const same = me.hero === now.hero && me.input === now.input && me.suited === now.suited && me.name === now.name && me.party === now.party;
    this.me = me;
    if (same) return;
    this.rev += 1;
    // Directly, so it shows at once; and on the room's list, for whoever arrives later.
    this.sayWho(false);
    void this.channel?.track(this.meta());
  }

  onFight(listener: (fight: FightEvent) => void): () => void {
    this.fightListeners.add(listener);
    return () => this.fightListeners.delete(listener);
  }

  onZap(listener: (zap: ZapEvent) => void): () => void {
    this.zapListeners.add(listener);
    return () => this.zapListeners.delete(listener);
  }

  onShot(listener: (shot: ShotEvent) => void): () => void {
    this.shotListeners.add(listener);
    return () => this.shotListeners.delete(listener);
  }

  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private emitChange() {
    for (const listener of this.changeListeners) listener();
  }

  leave() {
    this.left = true;
    window.clearInterval(this.sweep);
    window.clearTimeout(this.answering);
    this.moves.cancel();
    this.whos.cancel();
    const channel = this.channel;
    this.channel = null;
    this.peers.clear();
    if (channel) void supabase()?.removeChannel(channel);
    this.emitChange();
  }
}
