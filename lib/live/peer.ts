// What someone says about themselves (through the room's list of who is here,
// or directly), folded into the peer we draw. A peer who goes from dormant to
// suited is suiting up right now.

import { heroBy, isHeroKey } from "./heroes";
import { cleanName } from "./identity";
import { Track } from "./interp";
import type { Peer } from "./room";

export interface PeerMeta {
  /** A hero of the cast, or one forged for them ("x:<seed>"). */
  hero: string;
  input: "mouse" | "touch";
  /** Missing from older clients, whose heroes were always on. */
  suited?: boolean;
  /** The name they gave, if any. */
  name?: string;
  /** Whose screens theirs is linked with ("" or missing: nobody's). */
  party?: string;
  /** Counts up each time they change any of this, so late news does not undo later news. */
  rev?: number;
}

export function mergePeer(known: Peer | undefined, session: string, meta: PeerMeta, now: number): Peer {
  const suited = meta.suited !== false;
  const hero = isHeroKey(meta.hero) ? meta.hero : heroBy(null).key;
  const name = cleanName(meta.name);
  const party = typeof meta.party === "string" ? meta.party.slice(0, 40) : "";
  const rev = typeof meta.rev === "number" ? meta.rev : 0;
  if (!known) {
    return { session, hero, input: meta.input, suited, suitAt: 0, name, party, rev, at: null, heard: 0, view: "", track: new Track(), pose: "idle", poseAt: 0, clickAt: 0 };
  }
  if (rev < known.rev) return known;
  if (suited && !known.suited) known.suitAt = now;
  known.hero = hero;
  known.input = meta.input;
  known.suited = suited;
  known.name = name;
  known.party = party;
  known.rev = rev;
  return known;
}
