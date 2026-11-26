// What the room's presence says about someone, folded into the peer we draw.
// A peer who goes from dormant to suited is suiting up right now.

import type { HeroId } from "./heroes";
import { Track } from "./interp";
import type { Peer } from "./room";

export interface PeerMeta {
  hero: HeroId;
  input: "mouse" | "touch";
  /** Missing from older clients, whose heroes were always on. */
  suited?: boolean;
}

export function mergePeer(known: Peer | undefined, session: string, meta: PeerMeta, now: number): Peer {
  const suited = meta.suited !== false;
  if (!known) {
    return { session, hero: meta.hero, input: meta.input, suited, suitAt: 0, view: "", track: new Track(), pose: "idle", poseAt: 0, clickAt: 0 };
  }
  if (suited && !known.suited) known.suitAt = now;
  known.hero = meta.hero;
  known.input = meta.input;
  known.suited = suited;
  return known;
}
