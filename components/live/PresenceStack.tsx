"use client";

import { useEffect, useRef, useState } from "react";
import { HEROES, heroBy } from "@/lib/live/heroes";
import { NAME_MAX } from "@/lib/live/identity";
import { usePresence } from "@/lib/live/presence";
import type { View } from "@/lib/live/view";
import { SuperCursor } from "./SuperCursor";

const quiet = "font-mono text-[10px] uppercase tracking-[0.14em]";
const panel =
  "fixed top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] right-3 z-40 w-72 max-w-[calc(100vw-1.5rem)] glass-panel rounded-3xl p-3 text-ink sm:absolute sm:top-full sm:right-0 sm:mt-2";
const small = "h-9 rounded-full px-3 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors";

interface Props {
  /** Your hero: one of the cast, or one forged for you. */
  hero: string;
  /** The name you gave ("" shows your hero's). */
  name: string;
  /** Heroes you earned by making comics. */
  earned: string[];
  /** Whose screens yours is linked with ("": nobody's). */
  party: string;
  /** Who you asked to link, while they have not answered. */
  asked: string | null;
  /** Who is asking to link with you. */
  invite: string | null;
  /** What a view is, in words ("Reading PIANISSIMO"). */
  describe(view: View | null): string;
  onName(name: string): void;
  onHero(key: string): void;
  onLink(session: string): void;
  onUnlink(): void;
  /** Whose screen yours goes with, if anyone's. */
  following: string | null;
  /** Go with them: your screen goes where theirs is, and keeps going with them. */
  onFollow(session: string): void;
  onAnswer(ok: boolean): void;
}

/**
 * Who is here, at the top of the page: the others' faces, then yours. The
 * others open a list: see what each is looking at, go there, or link screens
 * so you read together. Yours opens who you are: your name and your cursor.
 */
export function PresenceStack({ hero, name, earned, party, asked, invite, describe, onName, onHero, onLink, onUnlink, following, onFollow, onAnswer }: Props) {
  const { peers } = usePresence();
  const [open, setOpen] = useState<"people" | "you" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const others = peers.slice(0, 4);
  const you = heroBy(hero);
  const linked = party ? peers.filter((p) => p.party === party) : [];
  const inviter = invite ? peers.find((p) => p.session === invite) : undefined;

  // Typing a name: everyone hears it once you pause, not letter by letter.
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => {
    if (draft === null) return;
    const timer = window.setTimeout(() => onName(draft), 500);
    return () => window.clearTimeout(timer);
  }, [draft, onName]);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  const called = (peer: { name: string; hero: string }) => peer.name || heroBy(peer.hero).name;
  const toggle = (which: "people" | "you") => setOpen((now) => (now === which ? null : which));
  const cursors = [...earned, ...HEROES.map((h) => h.key)];

  return (
    <div ref={root} className="relative flex items-center">
      {peers.length > 0 && (
        <button
          type="button"
          onClick={() => toggle("people")}
          aria-expanded={open === "people"}
          aria-label={`${peers.length} ${peers.length === 1 ? "other person" : "other people"} here. See who, or link screens`}
          title={`${peers.length + 1} here`}
          className="flex h-11 items-center rounded-full pr-0.5 pl-1.5"
        >
          <span className="flex -space-x-3">
            {others.map((peer) => (
              <span
                key={peer.session}
                className={`grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-paper ring-2 ${party && peer.party === party ? "ring-accent" : "ring-stage"}`}
              >
                <SuperCursor hero={peer.hero} size={26} badge />
              </span>
            ))}
            {peers.length > others.length && (
              <span className="grid h-9 w-9 place-items-center rounded-full bg-ink font-mono text-[10px] text-paper ring-2 ring-stage">+{peers.length - others.length}</span>
            )}
          </span>
        </button>
      )}
      <button
        type="button"
        onClick={() => toggle("you")}
        aria-expanded={open === "you"}
        aria-label={`You are ${name || you.name}. Change your name or cursor`}
        title={`You are ${name || you.name}`}
        className={`grid h-11 w-11 place-items-center overflow-hidden rounded-full transition-colors hover:bg-ink/5 ${open === "you" ? "bg-ink/5" : ""}`}
      >
        <SuperCursor hero={hero} size={28} badge />
      </button>

      {invite && (
        <div role="alertdialog" aria-label="Link screens" className={panel}>
          <p className="text-[13.5px] leading-snug">
            <b className="font-semibold">{inviter ? called(inviter) : "Someone"}</b> wants to link screens: you would turn pages together.
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => onAnswer(false)} className={`${small} text-mute hover:text-ink`}>
              Not now
            </button>
            <button type="button" onClick={() => onAnswer(true)} className={`${small} bg-ink text-paper`}>
              Link
            </button>
          </div>
        </div>
      )}

      {open === "people" && !invite && (
        <div role="dialog" aria-label="Who is here" className={panel}>
          <p className={`${quiet} text-mute`}>{peers.length + 1} here</p>
          <ul className="mt-2 max-h-[50dvh] space-y-1 overflow-y-auto">
            {peers.map((peer) => {
              const h = heroBy(peer.hero);
              const together = !!party && peer.party === party;
              const where = describe(peer.at);
              return (
                <li key={peer.session} className="flex items-center gap-2 py-1">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-white ring-1 ${together ? "ring-accent" : "ring-line"}`}>
                    <SuperCursor hero={peer.hero} size={24} badge />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{called(peer)}</span>
                    <span className="block truncate text-[11px] text-mute">{together ? "Linked with you" : where || `${h.name}, ${h.move.toLowerCase()}`}</span>
                  </span>
                  {!together && peer.at && (
                    <button
                      type="button"
                      disabled={following === peer.session}
                      onClick={() => {
                        onFollow(peer.session);
                        setOpen(null);
                      }}
                      title={where ? `Go with them: ${where}` : "Go with them"}
                      className={`${small} shrink-0 bg-ink px-3 text-paper disabled:bg-ink/10 disabled:text-mute`}
                    >
                      {following === peer.session ? "With them" : "Go with"}
                    </button>
                  )}
                  {!together && (
                    <button type="button" disabled={asked === peer.session} onClick={() => onLink(peer.session)} className={`${small} shrink-0 px-2 text-mute hover:text-ink disabled:opacity-40`}>
                      {asked === peer.session ? "Asked" : "Link"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {party ? (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
              <p className="text-[11.5px] leading-snug text-mute">{linked.length ? `Screens linked with ${linked.map(called).join(", ")}.` : "Screens linked. Nobody else is in yet."}</p>
              <button type="button" onClick={onUnlink} className={`${small} shrink-0 text-accent`}>
                Unlink
              </button>
            </div>
          ) : (
            <p className="mt-2 border-t border-line pt-2 text-[11.5px] leading-snug text-mute">Go with someone and your screen follows theirs. Link and you both turn pages together.</p>
          )}
        </div>
      )}

      {open === "you" && !invite && (
        <div role="dialog" aria-label="You" className={panel}>
          <label className={`${quiet} block text-mute`} htmlFor="hero-name">
            Your name
          </label>
          <input
            id="hero-name"
            value={draft ?? name}
            maxLength={NAME_MAX}
            placeholder={you.name}
            autoComplete="nickname"
            enterKeyHint="done"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => draft !== null && onName(draft)}
            onKeyDown={(event) => {
              if (event.key === "Enter") (event.target as HTMLInputElement).blur();
            }}
            className="mt-1 w-full rounded-lg border border-line bg-ink/5 px-3 py-2 text-base outline-none focus:border-ink sm:text-[14px]"
          />
          <p className={`${quiet} mt-3 text-mute`}>Your cursor</p>
          <div className="mt-1 grid max-h-[40dvh] grid-cols-5 gap-1 overflow-y-auto">
            {cursors.map((key) => {
              const h = heroBy(key);
              const on = key === hero;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${h.name}: ${h.move}`}
                  title={`${h.name}: ${h.move}`}
                  onClick={() => onHero(key)}
                  className={`relative grid h-11 w-11 place-items-center overflow-hidden rounded-full transition-colors ${on ? "bg-white ring-2 ring-ink" : "hover:bg-ink/5"}`}
                >
                  <SuperCursor hero={key} size={26} badge />
                  {key !== h.id && <span className="absolute right-1 bottom-1 h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[12px] leading-snug">
            <b className="font-semibold">{you.name}</b>
            <span className="text-mute">
              {" "}
              · {you.move} · {you.type}
            </span>
          </p>
          <p className="mt-1 text-[11.5px] leading-snug text-mute">
            {earned.length ? "Dotted ones are yours alone: one for each comic you made." : "Make a comic and it earns you a cursor nobody else has."}
          </p>
        </div>
      )}
    </div>
  );
}
