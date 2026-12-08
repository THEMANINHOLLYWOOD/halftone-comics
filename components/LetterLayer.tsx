"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client";
import { EMPTY, sameSpot, setSpot, spotText, writtenFor, type Spot } from "@/lib/drafts";
import { changeDraft, draftKey, useDrafts, useScript } from "@/lib/editing";
import { MAX_BALLOONS } from "@/lib/edits";
import { chipSpot, fontSize, growBox, letterBox, lettersFor, roomyBox, type Box, type Letter, type LetterMap } from "@/lib/letters";
import type { Comic, ComicPage, ScriptPanel } from "@/lib/types";
import { GrowingText } from "./GrowingText";
import { IconClose, IconRedraw } from "./icons";
import { useSheetRect, type SheetRect } from "./useSheetRect";

interface Props {
  /** Where the page sits on screen right now. */
  getRect(): SheetRect | null;
  comic: Comic;
  /** A drawn story page. */
  page: ComicPage;
}

const LIMIT = { balloon: 160, caption: 200, sfx: 30 } as const;
const PAGE: Box = { x: 0, y: 0, w: 1, h: 1 };
/** A panel's number, in px. */
const CHIP = 28;
const quiet = "font-mono text-[10px] uppercase tracking-[0.14em]";
/** Lettering as a comic has it, so a reworded balloon reads like the page around it. */
const lettering = "font-sans font-bold italic uppercase leading-[1.12] text-center text-ink";
const SKIN = {
  balloon: "rounded-[46%] border-2 border-ink bg-white",
  caption: "rounded-[3px] border-2 border-ink bg-[#ffe45c]",
  sfx: "rounded-md border-2 border-dashed border-accent bg-white/90",
} as const;

const spotOf = (letter: Letter): Spot =>
  letter.kind === "balloon" ? { kind: "balloon", panel: letter.panel, index: letter.index } : { kind: letter.kind, panel: letter.panel };

/**
 * The page's words, live on the page. Every balloon, caption and sound effect
 * is a box you can click and type in; the box grows with what you write, so
 * you see the change where it will be drawn. Each panel has a number to click
 * for what the panel shows. Nothing is sent from here: it all goes into the
 * page's draft, the same one the side panel edits, and is drawn when applied.
 */
export function LetterLayer({ getRect, comic, page }: Props) {
  const rect = useSheetRect(getRect);
  const busy = comic.status === "generating";
  const { script } = useScript(comic.id, busy);
  const drafts = useDrafts();
  const key = draftKey(comic.id, page.id);
  const draft = drafts[key] ?? EMPTY;
  const written = writtenFor(script, comic.pages, page).panels;
  const panels = draft.panels ?? written;

  // Where the words are on this drawing: asked for once per revision of the page.
  const mapKey = `${comic.id}:${page.id}:${page.rev ?? 0}`;
  const [found, setFound] = useState<{ key: string; map: LetterMap; guessed: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    api<{ map: LetterMap; guessed?: boolean }>(`/api/comics/${comic.id}/pages/${page.id}/letters`)
      .then((r) => live && setFound({ key: mapKey, map: r.map, guessed: !!r.guessed }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [comic.id, page.id, mapKey]);
  const map = found?.key === mapKey ? found.map : null;

  const [active, setActive] = useState<Spot | null>(null);
  const [panelOpen, setPanelOpen] = useState<number | null>(null);
  // Another page: whatever was open belonged to the last one.
  const [shown, setShown] = useState(mapKey);
  if (shown !== mapKey) {
    setShown(mapKey);
    setActive(null);
    setPanelOpen(null);
  }

  const letters = useMemo(() => (map && panels ? lettersFor(map, panels) : []), [map, panels]);

  if (!rect || !map || !panels || !written) {
    return rect && !map && !busy ? (
      <p
        className={`${quiet} pointer-events-none fixed z-[16] w-max -translate-x-1/2 rounded-full bg-ink/80 px-3 py-1.5 text-paper`}
        style={{ left: rect.left + rect.width / 2, top: rect.top + rect.height - 34 }}
      >
        Finding the words…
      </p>
    ) : null;
  }

  const place = (box: Box) => ({ left: box.x * rect.width, top: box.y * rect.height, width: box.w * rect.width, height: box.h * rect.height });
  const write = (spot: Spot, value: string) => changeDraft(key, { panels: setSpot(panels, spot, value) });
  const patchPanel = (at: number, patch: Partial<ScriptPanel>) => changeDraft(key, { panels: panels.map((p, i) => (i === at ? { ...p, ...patch } : p)) });
  const cast = script?.characters.map((c) => c.name) ?? [];

  const was = (spot: Spot) => spotText(written, spot);
  const now = (spot: Spot) => spotText(panels, spot);
  const reworded = (spot: Spot) => was(spot).trim() !== now(spot).trim();
  const redrawn = (at: number) => !!written[at] && !!panels[at] && written[at].action.trim() !== panels[at].action.trim();
  const changes = letters.filter((l) => reworded(spotOf(l))).length + panels.filter((_, at) => redrawn(at)).length + (panels.length !== written.length ? 1 : 0);

  /** The box a piece of lettering takes now: grown with its new words, and big enough to type in. */
  const boxFor = (letter: Letter, typing: boolean): Box => {
    const spot = spotOf(letter);
    const home = map.panels[letter.panel] ?? PAGE;
    const fresh = typing || reworded(spot);
    // New words are shown where they will be drawn, with the room they need to be read.
    const grown = fresh ? roomyBox(growBox(letter, was(spot), now(spot), home), home, rect, now(spot)) : letter;
    if (!typing) return grown;
    // Small on a phone: never smaller than a thumb can type in.
    const w = Math.min(Math.max(grown.w, 150 / rect.width), 1);
    const h = Math.min(Math.max(grown.h, 54 / rect.height), 1);
    return { w, h, x: Math.min(Math.max(grown.x + grown.w / 2 - w / 2, 0), 1 - w), y: Math.min(Math.max(grown.y + grown.h / 2 - h / 2, 0), 1 - h) };
  };

  // The strip at the foot of the page where the hint and the redraw button sit: numbers keep out of it too.
  const footW = Math.min(260 / rect.width, 1);
  const footH = Math.min(50 / rect.height, 1);
  const footer: Box = { x: 0.5 - footW / 2, y: 1 - footH, w: footW, h: footH };

  const done = () => setActive(null);
  const send = () => {
    setActive(null);
    setPanelOpen(null);
    window.dispatchEvent(new Event("edit-apply"));
  };

  const addBalloon = (at: number) => {
    const lines = panels[at].dialogue ?? [];
    if (lines.length >= MAX_BALLOONS) return;
    patchPanel(at, { dialogue: [...lines, { speaker: cast[0] ?? "", text: "" }] });
    setPanelOpen(null);
    setActive({ kind: "balloon", panel: at, index: lines.length });
  };
  const addSpot = (at: number, kind: "caption" | "sfx") => {
    setPanelOpen(null);
    setActive({ kind, panel: at });
  };

  // What is being typed in may have no box yet (a caption or sound that was not there before).
  const shownLetters = [...letters];
  if (active && active.kind !== "action" && !letters.some((l) => sameSpot(spotOf(l), active))) {
    shownLetters.push(letterBox(map, active.panel, active.kind, active.kind === "balloon" ? active.index : 0));
  }

  return (
    <div
      className="pointer-events-none fixed z-[16]"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      onKeyDown={(event) => {
        // Typing here should never turn pages on the stage behind.
        event.stopPropagation();
      }}
    >
      {/* Panels that will be drawn again, outlined; and each panel's number, to click for what it shows. */}
      {map.panels.map((panel) => {
        const at = panel.panel;
        if (!panels[at]) return null;
        const spot = place(panel);
        const open = panelOpen === at;
        // The number keeps clear of the words: it takes a corner of the panel that has none.
        const corner = chipSpot(panel, [...letters, footer], { w: CHIP / rect.width, h: CHIP / rect.height });
        const chip = { left: corner.x * rect.width, top: corner.y * rect.height };
        return (
          <div key={`panel-${at}`}>
            {redrawn(at) && (
              <div className="absolute rounded-[3px] border-2 border-dashed border-accent bg-accent/10" style={spot}>
                <span className={`${quiet} absolute top-1/2 left-1/2 w-max -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent px-2.5 py-1 text-paper shadow`}>Drawn again</span>
              </div>
            )}
            <button
              type="button"
              aria-expanded={open}
              aria-label={`Panel ${at + 1}: change what it shows`}
              title={`Panel ${at + 1}: change what it shows`}
              onClick={() => {
                setActive(null);
                setPanelOpen(open ? null : at);
              }}
              className={`pointer-events-auto absolute grid h-7 w-7 place-items-center rounded-full font-mono text-[11px] shadow ring-2 ring-paper transition-transform hover:scale-110 ${
                open || redrawn(at) ? "bg-accent text-paper" : "bg-ink text-paper"
              }`}
              style={chip}
            >
              {at + 1}
            </button>
            {open && (
              <div
                role="dialog"
                aria-label={`Panel ${at + 1}`}
                className="pointer-events-auto absolute z-10 w-[min(18rem,calc(100%-1rem))] rounded-xl bg-paper p-2.5 text-ink shadow-xl ring-1 ring-line"
                style={{ left: Math.min(Math.max(chip.left + CHIP - 288, 8), Math.max(rect.width - 296, 8)), top: Math.min(chip.top + CHIP + 6, Math.max(rect.height - 190, 0)) }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setPanelOpen(null);
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send();
                }}
              >
                <div className="flex items-center justify-between">
                  <span className={`${quiet} text-mute`}>Panel {at + 1} shows</span>
                  <button type="button" onClick={() => setPanelOpen(null)} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-full text-mute hover:bg-ink/5 hover:text-ink">
                    <IconClose size={12} />
                  </button>
                </div>
                <GrowingText
                  autoFocus
                  // Start typing after what is already there, not in front of it.
                  onFocus={(event) => event.currentTarget.setSelectionRange(event.currentTarget.value.length, event.currentTarget.value.length)}
                  value={panels[at].action}
                  onChange={(value) => patchPanel(at, { action: value })}
                  rows={2}
                  maxHeight={140}
                  maxLength={400}
                  aria-label={`Panel ${at + 1}: what is drawn`}
                  placeholder="What is drawn in this panel?"
                  className="mt-1 w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-base leading-snug outline-none focus:border-ink sm:text-[13.5px]"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {(panels[at].dialogue ?? []).length < MAX_BALLOONS && (
                    <button type="button" onClick={() => addBalloon(at)} className="h-8 rounded-full px-2.5 text-[12.5px] text-mute hover:bg-ink/5 hover:text-ink">
                      + Balloon
                    </button>
                  )}
                  {!panels[at].caption?.trim() && (
                    <button type="button" onClick={() => addSpot(at, "caption")} className="h-8 rounded-full px-2.5 text-[12.5px] text-mute hover:bg-ink/5 hover:text-ink">
                      + Caption
                    </button>
                  )}
                  {!panels[at].sfx?.trim() && (
                    <button type="button" onClick={() => addSpot(at, "sfx")} className="h-8 rounded-full px-2.5 text-[12.5px] text-mute hover:bg-ink/5 hover:text-ink">
                      + Sound
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11.5px] leading-snug text-mute">Tell a different story here and this panel is drawn again. The rest of the page stays.</p>
              </div>
            )}
          </div>
        );
      })}

      {shownLetters.map((letter) => {
        const spot = spotOf(letter);
        const id = `${letter.panel}:${letter.kind}:${letter.index}`;
        const typing = sameSpot(spot, active);
        const text = now(spot);
        const changed = reworded(spot);
        const box = boxFor(letter, typing);
        const at = place(box);
        const size = fontSize(at.width, at.height, text || was(spot));
        const what = letter.kind === "balloon" ? `Balloon ${letter.index + 1}` : letter.kind === "caption" ? "Caption" : "Sound";

        if (typing) {
          const line = letter.kind === "balloon" ? panels[letter.panel]?.dialogue?.[letter.index] : undefined;
          return (
            <LetterEditor
              key={id}
              at={at}
              skin={SKIN[letter.kind]}
              size={size}
              label={`Panel ${letter.panel + 1}, ${what.toLowerCase()}`}
              value={text}
              limit={LIMIT[letter.kind]}
              speaker={line?.speaker}
              cast={cast}
              onSpeaker={(speaker) => patchPanel(letter.panel, { dialogue: panels[letter.panel].dialogue.map((l, i) => (i === letter.index ? { ...l, speaker } : l)) })}
              onChange={(value) => write(spot, value)}
              onDone={done}
              onSend={send}
            />
          );
        }
        return (
          <button
            key={id}
            type="button"
            aria-label={`Panel ${letter.panel + 1}, ${what.toLowerCase()}: ${text || "empty"}. Rewrite it`}
            title={`${what}: click to rewrite`}
            onClick={() => {
              setPanelOpen(null);
              setActive(spot);
            }}
            className={`pointer-events-auto absolute grid cursor-text place-items-center overflow-hidden transition-shadow hover:shadow-[0_0_0_3px_var(--color-accent)] ${
              changed
                ? `${SKIN[letter.kind]} shadow-[0_0_0_2px_var(--color-accent)]`
                : letter.seen
                  ? "rounded-[40%]"
                  : "rounded-[40%] border-2 border-dashed border-ink/50 bg-white/40"
            }`}
            // (Padding from the box itself: a percentage would be taken of the whole page.)
            style={{ ...at, padding: `${at.height * 0.07}px ${at.width * 0.07}px` }}
          >
            {changed &&
              (text.trim() ? (
                <span className={lettering} style={{ fontSize: size }}>
                  {text}
                </span>
              ) : (
                <span className={`${quiet} text-accent`}>Taken out</span>
              ))}
          </button>
        );
      })}

      {/* What is waiting to be drawn, and the way to draw it, right under the page's own words. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
        {changes > 0 ? (
          <button
            type="button"
            onClick={send}
            disabled={busy}
            className={`${quiet} pointer-events-auto flex h-9 items-center gap-2 rounded-full bg-accent pr-4 pl-3 text-paper shadow-lg disabled:opacity-50`}
          >
            <IconRedraw size={15} />
            {busy ? "Drawing" : `Redraw with ${changes} change${changes === 1 ? "" : "s"}`}
          </button>
        ) : (
          !active &&
          panelOpen === null && (
            <p className={`${quiet} max-w-[calc(100%-1rem)] rounded-2xl bg-ink/80 px-3 py-1.5 text-center text-paper`}>
              {found?.guessed ? "Click a box to rewrite its words" : "Click any words to rewrite them"}
            </p>
          )
        )}
      </div>
    </div>
  );
}

interface EditorProps {
  at: { left: number; top: number; width: number; height: number };
  skin: string;
  size: number;
  label: string;
  value: string;
  limit: number;
  /** A balloon's speaker; undefined for captions and sounds. */
  speaker?: string;
  cast: string[];
  onSpeaker(name: string): void;
  onChange(value: string): void;
  onDone(): void;
  onSend(): void;
}

/** The box being typed in: the balloon itself, with the cursor in it. */
function LetterEditor({ at, skin, size, label, value, limit, speaker, cast, onSpeaker, onChange, onDone, onSend }: EditorProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const names = speaker !== undefined ? [...new Set([speaker, ...cast].filter(Boolean))] : [];
  return (
    <div
      ref={wrap}
      className="pointer-events-auto absolute z-20"
      style={at}
      onBlur={(event) => {
        // Moving between the words and who says them is still the same box.
        if (!wrap.current?.contains(event.relatedTarget as Node | null)) onDone();
      }}
    >
      {speaker !== undefined && names.length > 0 && (
        <select
          value={speaker}
          onChange={(event) => onSpeaker(event.target.value)}
          aria-label={`${label}: who says it`}
          className="absolute -top-8 left-1/2 h-7 max-w-[11rem] -translate-x-1/2 rounded-full border border-line bg-paper px-2 font-mono text-[10px] uppercase tracking-[0.1em] text-ink shadow"
        >
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      )}
      <textarea
        ref={field}
        value={value}
        maxLength={limit}
        aria-label={`${label}: the words`}
        placeholder="Type the words"
        onChange={(event) => onChange(event.target.value.replace(/\n/g, " "))}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onSend();
          } else if (event.key === "Enter" || event.key === "Escape") {
            event.preventDefault();
            onDone();
          }
        }}
        className={`h-full w-full resize-none overflow-y-auto px-[7%] py-[5%] [scrollbar-width:none] font-sans font-bold uppercase italic leading-[1.12] text-ink shadow-[0_0_0_3px_var(--color-accent),0_10px_30px_-10px_rgb(0_0_0/0.6)] outline-none placeholder:font-normal placeholder:text-mute placeholder:normal-case placeholder:not-italic ${skin} text-center`}
        style={{ fontSize: Math.max(size, 12) }}
      />
    </div>
  );
}
