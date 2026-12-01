"use client";

// A live room on Supabase Realtime: who is here (presence) and where their
// heroes are (broadcast). One room for the shelf, one per comic being read.
// Nothing is stored; if the service refuses or limits us, the room goes quiet.

import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../session";
import { sendRate } from "./budget";
import type { HeroId } from "./heroes";
import type { Track } from "./interp";
import { mergePeer, type PeerMeta } from "./peer";
import { Trailing } from "./throttle";
import type { View } from "./view";

export type Place = "shelf" | `comic:${string}`;
/** What someone's hero is doing, as they tell the room: what it is over, or a press ("click"). */
export type PeerPose = "idle" | "move" | "hover" | "aim" | "blocked" | "drag" | "click";

export interface Me {
  session: string;
  hero: HeroId;
  input: "mouse" | "touch";
  /** Dormant until their first press; everyone sees the suit go on. */
  suited: boolean;
}

export interface Peer {
  session: string;
  hero: HeroId;
  input: "mouse" | "touch";
  suited: boolean;
  /** When we saw them suit up (0 if they were suited when we met). */
  suitAt: number;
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
}

/** One hero firing their power at another's cursor. */
export interface ZapEvent {
  from: string;
  to: string;
}

/**
 * What everyone shares as it happens. view: the one view (which comic, which
 * page), numbered so the latest wins. hello: someone new asking for it. pull:
 * a page being pulled over (null: let go). tear: a bag being torn, this far.
 * comic: someone changed this comic (new words, a redraw, pages added), so look again.
 */
export interface Relays {
  view: { s: string; v: number; view: View };
  hello: { s: string };
  pull: { s: string; leaf: number; dir: 1 | -1; tip: number | null };
  tear: { s: string; key: string; p: number };
  comic: { s: string; id: string; gone?: boolean };
}
const RELAYS: (keyof Relays)[] = ["view", "hello", "pull", "tear", "comic"];

/** A shot fired across the stage (at a control, or another hero): from a to b, in stage places. */
export interface ShotEvent {
  s: string;
  h: HeroId;
  a: { v: string; x: number; y: number };
  b: { v: string; x: number; y: number };
}

const MAX_PEERS = 20;

export class Room {
  peers = new Map<string, Peer>();
  down = false;
  private channel: RealtimeChannel | null = null;
  /** Positions, throttled to the room's budget; the last one always goes out. */
  private moves = new Trailing<{ v: string; x: number; y: number }>((p) => {
    if (this.down || !this.channel) return;
    void this.channel.send({ type: "broadcast", event: "move", payload: { s: this.me.session, ...p } });
  });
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
    const topic = `realtime:place:${place}`;
    for (const old of sb.getChannels().filter((c) => c.topic === topic)) await sb.removeChannel(old);
    if (this.left) return;
    const channel = sb.channel(`place:${place}`, {
      config: { presence: { key: me.session }, broadcast: { self: false } },
    });
    channel
      .on("presence", { event: "sync" }, () => this.syncPresence())
      .on("broadcast", { event: "move" }, ({ payload }) => {
        const peer = this.peers.get(payload?.s);
        if (!peer || typeof payload.x !== "number" || typeof payload.y !== "number") return;
        peer.view = String(payload.v ?? "");
        peer.track.push(payload.x, payload.y, performance.now());
      })
      .on("broadcast", { event: "act" }, ({ payload }) => {
        const peer = this.peers.get(payload?.s);
        if (!peer) return;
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
          // New here (or back): ask what everyone is looking at.
          this.relay("hello", { s: this.me.session });
          this.emitChange();
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          this.down = true;
          this.emitChange();
        }
      });
    this.channel = channel;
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
    for (const session of [...this.peers.keys()]) if (!seen.has(session)) this.peers.delete(session);
    this.emitChange();
  }

  /** Everyone here, you included. */
  get people(): number {
    return this.peers.size + 1;
  }

  /** Where your hero is: sent only when someone else is here, and less often as the room fills. */
  move(view: string, x: number, y: number) {
    const rate = sendRate(this.people);
    if (!rate || this.down || !this.channel) return;
    this.moves.push({ v: view, x: +x.toFixed(4), y: +y.toFixed(4) }, 1000 / rate);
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

  /** Tell everyone else in the room (the view, a pull, a tear...). */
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
    return { hero: this.me.hero, input: this.me.input, suited: this.me.suited };
  }

  /** Who you are changed (your hero, or your suit went on): tell the room. */
  update(me: Me) {
    const same = me.hero === this.me.hero && me.input === this.me.input && me.suited === this.me.suited;
    this.me = me;
    if (!same) void this.channel?.track(this.meta());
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
    this.moves.cancel();
    const channel = this.channel;
    this.channel = null;
    this.peers.clear();
    if (channel) void supabase()?.removeChannel(channel);
    this.emitChange();
  }
}
