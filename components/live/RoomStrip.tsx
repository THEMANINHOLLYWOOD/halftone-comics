"use client";

import { heroBy } from "@/lib/live/heroes";
import type { Peer } from "@/lib/live/room";
import { IconClose } from "../icons";
import { SuperCursor } from "./SuperCursor";

interface Props {
  /** Everyone in the same comic as you (not you). */
  here: Peer[];
  /** Whoever you are following, if anyone. */
  leader: Peer | null;
  onFollow(session: string): void;
  onLeave(): void;
}

const called = (peer: { name: string; hero: string }) => peer.name || heroBy(peer.hero).name;

/**
 * Who is in this comic with you, up in the header's empty corner so it never
 * sits on a page. Following someone, it says whose screen yours goes with,
 * and one tap stops. Otherwise each face is a tap to go with them.
 */
export function RoomStrip({ here, leader, onFollow, onLeave }: Props) {
  if (leader) {
    const rest = here.filter((p) => p.session !== leader.session).slice(0, 2);
    return (
      <div className="room-strip glass flex h-11 max-w-full min-w-0 items-center gap-1.5 rounded-full pr-1 pl-1.5" role="status" aria-live="polite">
        <span className="flex shrink-0 -space-x-2.5">
          {[leader, ...rest].map((peer, i) => (
            <span key={peer.session} className={`grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-white ring-2 ${i === 0 ? "ring-ink" : "ring-paper"}`}>
              <SuperCursor hero={peer.hero} size={22} badge />
            </span>
          ))}
        </span>
        <span className="min-w-0 truncate text-[12.5px] leading-tight">
          <span className="text-mute">With </span>
          <b className="font-semibold">{called(leader)}</b>
        </span>
        <button
          type="button"
          onClick={onLeave}
          aria-label={`Stop following ${called(leader)}`}
          title="Go your own way"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-mute transition-colors hover:bg-ink/5 hover:text-ink active:scale-90"
        >
          <IconClose size={16} />
        </button>
      </div>
    );
  }
  if (!here.length) return null;
  const faces = here.slice(0, 3);
  return (
    <div className="room-strip flex h-11 min-w-0 items-center gap-1.5">
      <span className="flex shrink-0 -space-x-2.5">
        {faces.map((peer) => (
          <button
            key={peer.session}
            type="button"
            onClick={() => onFollow(peer.session)}
            aria-label={`${called(peer)} is reading this too. Go with them`}
            title={`Go with ${called(peer)}`}
            className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-white ring-2 ring-paper transition-transform active:scale-90"
          >
            <SuperCursor hero={peer.hero} size={24} badge />
          </button>
        ))}
      </span>
      <span className="font-mono text-[9.5px] tracking-[0.14em] whitespace-nowrap text-mute uppercase">
        {here.length > faces.length ? `+${here.length - faces.length} ` : ""}here too
      </span>
    </div>
  );
}
