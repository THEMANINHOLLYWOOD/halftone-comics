"use client";

// What is inside each kind of card on the board. They edit the same drafts as
// the side panel (components/EditPanel.tsx), with the same boxes, limits and
// wording, so the two can be used turn about.

import type { Ref } from "react";
import { pageUrl } from "@/lib/client";
import type { CoverDraft } from "@/lib/drafts";
import { MAX_BALLOONS } from "@/lib/edits";
import type { Comic, ComicPage, ComicScript, ScriptPanel } from "@/lib/types";
import { GrowingText } from "../GrowingText";
import { IconClose, IconPlus, IconRedraw, IconTrash } from "../icons";
import { IconOpen } from "./icons";

const quiet = "font-mono text-[10px] uppercase tracking-[0.14em] text-white/60";
/** A box to type in, on the dark card. Its text can be selected though the board around it cannot. */
const shape =
  "rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-white/90 outline-none select-text placeholder:text-white/40 focus:border-white/60 focus:bg-white/[0.08]";
/** The size of what is typed: 16px on a phone (anything smaller makes iOS zoom in on focus), finer on a wider screen. */
const words = "text-base leading-snug sm:text-[13.5px]";
const boxBase = `${shape} ${words}`;
const box = `${boxBase} w-full`;
const soft = "h-8 rounded-full px-2.5 text-[12.5px] text-white/60 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-40";
const tiny = "grid h-8 w-7 shrink-0 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white";
const prose = "text-[13.5px] leading-snug text-white/85";
/** Words that are one line on the page (a title, a caption) are shown whole here, wrapped; a line break typed in them is a space. */
const oneLine = (value: string) => value.replace(/\s*\n\s*/g, " ");

// ---- the story -----------------------------------------------------------------

interface StoryProps {
  comic: Comic;
  script: ComicScript | null;
  /** The words have been fetched (they may still be none). */
  loaded: boolean;
  /** The add-pages control: open or not, and what is in it. */
  open: boolean;
  more: { count: number; note: string };
  noteRef: Ref<HTMLTextAreaElement>;
  /** The comic is being drawn: nothing can be added until it finishes. */
  busy: boolean;
  /** These pages are on their way. */
  adding: boolean;
  /** Something else is being sent. */
  held: boolean;
  copying: boolean;
  onOpen(open: boolean): void;
  onMore(more: { count: number; note: string }): void;
  onAdd(): void;
}

/** The story everything is drawn from, and where it is made longer. */
export function StoryCard({ comic, script, loaded, open, more, noteRef, busy, adding, held, copying, onOpen, onMore, onAdd }: StoryProps) {
  return (
    <div className="p-3">
      <h3 className="font-display text-[22px] leading-[1.05] tracking-wide break-words uppercase">{script?.title ?? comic.title}</h3>
      {script ? (
        <div className="mt-2.5 space-y-2.5">
          <p className={prose}>{script.logline}</p>
          <div>
            <p className={quiet}>Setting</p>
            <p className={`${prose} mt-0.5`}>{script.setting}</p>
          </div>
          {script.characters.length > 0 && (
            <div>
              <p className={quiet}>Cast</p>
              <p className={`${prose} mt-0.5`}>{script.characters.map((c) => c.name).join(", ")}</p>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2 text-[13px] leading-snug text-white/60">{loaded ? "This comic has no saved words, so there is nothing here to reword." : "Fetching the words…"}</p>
      )}

      <div className="mt-3 border-t border-white/10 pt-2.5">
        {open ? (
          <>
            <div className="flex items-center justify-between">
              <p className={quiet}>Keep the story going</p>
              <button type="button" onClick={() => onOpen(false)} aria-label="Close adding pages" title="Close" className={`${tiny} -mr-1`}>
                <IconClose size={12} />
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] text-white/60">Add</span>
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={more.count === n}
                  aria-label={`${n} more page${n === 1 ? "" : "s"}`}
                  onClick={() => onMore({ ...more, count: n })}
                  className={`h-8 min-w-8 rounded-full border px-2 font-mono text-[12px] transition-colors ${more.count === n ? "border-white bg-white text-[#141414]" : "border-white/15 text-white/80 hover:border-white/40"}`}
                >
                  {n}
                </button>
              ))}
              <span className="text-[13px] text-white/60">page{more.count === 1 ? "" : "s"} at the end</span>
            </div>
            <GrowingText
              ref={noteRef}
              autoFocus
              value={more.note}
              onChange={(value) => onMore({ ...more, note: value })}
              rows={2}
              maxHeight={160}
              maxLength={6000}
              aria-label="What happens next"
              placeholder="What happens next? Leave it empty and the story carries on by itself."
              className={`${box} mt-2`}
            />
            <button
              type="button"
              onClick={onAdd}
              disabled={busy || adding || held}
              className="mt-2 flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-accent text-[13px] text-white transition-opacity hover:opacity-90 disabled:opacity-35"
            >
              <IconPlus size={16} />
              {adding ? (copying ? "Making your copy" : "Adding") : busy ? "Drawing" : `Add ${more.count} page${more.count === 1 ? "" : "s"}${copying ? " to my copy" : ""}`}
            </button>
            <p className="mt-1.5 text-[12px] leading-snug text-white/60">
              {busy ? "Pages can be added as soon as this finishes." : copying ? "A copy is made for you first. The original is not touched." : "They are written and drawn after the last page."}
            </p>
          </>
        ) : (
          <button type="button" onClick={() => onOpen(true)} aria-expanded={false} className={`${soft} -ml-1.5 flex items-center gap-1.5`}>
            <IconPlus size={14} />
            Add pages
          </button>
        )}
      </div>
    </div>
  );
}

// ---- briefs --------------------------------------------------------------------

interface CoverBriefProps {
  cover: CoverDraft;
  onChange(cover: CoverDraft): void;
}

/** The front cover's words: its title, the line on it, and what its picture shows. */
export function CoverBrief({ cover, onChange }: CoverBriefProps) {
  return (
    <div className="space-y-1.5 p-2.5">
      <GrowingText
        value={cover.title}
        onChange={(value) => onChange({ ...cover, title: oneLine(value) })}
        rows={1}
        maxHeight={120}
        maxLength={60}
        aria-label="Cover: title"
        placeholder="Title"
        className={`${shape} w-full font-display text-[19px] leading-[1.15] tracking-wide uppercase`}
      />
      <GrowingText
        value={cover.blurb}
        onChange={(value) => onChange({ ...cover, blurb: oneLine(value) })}
        rows={1}
        maxHeight={90}
        maxLength={80}
        aria-label="Cover: cover line"
        placeholder="A line on the cover (optional)"
        className={box}
      />
      <GrowingText
        value={cover.concept}
        onChange={(value) => onChange({ ...cover, concept: value })}
        rows={3}
        maxHeight={180}
        maxLength={600}
        aria-label="Cover: what the cover shows"
        placeholder="What the cover shows"
        className={box}
      />
    </div>
  );
}

interface BackBriefProps {
  back: string;
  onChange(back: string): void;
}

/** What the back cover shows. */
export function BackBrief({ back, onChange }: BackBriefProps) {
  return (
    <div className="p-2.5">
      <GrowingText
        value={back}
        onChange={onChange}
        rows={3}
        maxHeight={180}
        maxLength={600}
        aria-label="Back: what the back cover shows"
        placeholder="What the back cover shows"
        className={box}
      />
    </div>
  );
}

interface PageBriefProps {
  /** "Page 2". */
  name: string;
  /** What happens on the page, as the script has it. */
  summary: string;
  /** Another panel can be added (the page has words, and room). */
  canAdd: boolean;
  busy: boolean;
  /** Being asked whether to remove it. */
  confirming: boolean;
  /** It is being removed, or something else is being sent. */
  held: boolean;
  copying: boolean;
  onAddPanel(): void;
  onConfirm(asking: boolean): void;
  onRemove(): void;
}

/** A story page in a sentence, with what can be done to the page as a whole. */
export function PageBrief({ name, summary, canAdd, busy, confirming, held, copying, onAddPanel, onConfirm, onRemove }: PageBriefProps) {
  return (
    <div className="p-3">
      <p className={summary ? prose : "text-[13px] leading-snug text-white/60"}>{summary || "This page's words are not here yet."}</p>
      <div className="mt-2 -mb-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 border-t border-white/10 pt-1.5">
        {confirming ? (
          <>
            <span className="px-1 text-[13px] text-white/90">
              Remove {name.toLowerCase()}
              {copying ? " in a copy of your own" : ""}?
            </span>
            <button type="button" onClick={onRemove} disabled={busy || held} className={`${soft} bg-accent text-white hover:bg-accent hover:opacity-90`}>
              Remove
            </button>
            <button type="button" onClick={() => onConfirm(false)} className={soft}>
              Keep
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onAddPanel} disabled={!canAdd} title="Add a panel (the page is drawn again)" className={`${soft} -ml-1.5`}>
              + Panel
            </button>
            <button type="button" onClick={() => onConfirm(true)} disabled={busy || held} className={`${soft} ml-auto flex items-center gap-1.5`}>
              <IconTrash size={14} />
              Remove this page
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** A brief with nothing to show: the comic has no saved words (or they are still on their way). */
export function EmptyBrief({ loaded }: { loaded: boolean }) {
  return <p className="p-3 text-[13px] leading-snug text-white/60">{loaded ? "No words are saved for this sheet. It can still be drawn again." : "Fetching the words…"}</p>;
}

// ---- a panel -------------------------------------------------------------------

interface PanelProps {
  /** "Page 2", and which of its panels this is (from 1). */
  sheet: string;
  number: number;
  panel: ScriptPanel;
  /** Who speaks first in a new balloon. */
  cast: string[];
  /** The page has other panels, so this one can go. */
  canRemove: boolean;
  onChange(patch: Partial<ScriptPanel>): void;
  onRemove(): void;
}

/** One panel's words: what is drawn, who says what, the caption and the sound. */
export function PanelCard({ sheet, number, panel, cast, canRemove, onChange, onRemove }: PanelProps) {
  const lines = panel.dialogue ?? [];
  const where = `${sheet}, panel ${number}`;
  return (
    <div className="p-2.5">
      <GrowingText
        value={panel.action}
        onChange={(value) => onChange({ action: value })}
        rows={2}
        maxHeight={140}
        maxLength={400}
        aria-label={`${where}: what is drawn`}
        placeholder="What is drawn in this panel?"
        className={box}
      />
      {lines.map((line, n) => (
        <div key={n} className="mt-1.5 flex items-start gap-1.5">
          <input
            value={line.speaker}
            onChange={(event) => onChange({ dialogue: lines.map((l, i) => (i === n ? { ...l, speaker: event.target.value } : l)) })}
            list="board-cast"
            maxLength={40}
            title={line.speaker}
            aria-label={`${where}, balloon ${n + 1}: who speaks`}
            placeholder="Who"
            className={`${shape} w-[150px] shrink-0 text-base leading-snug font-medium uppercase sm:w-[128px] sm:text-[12.5px] sm:leading-[1.5]`}
          />
          <GrowingText
            value={line.text}
            onChange={(value) => onChange({ dialogue: lines.map((l, i) => (i === n ? { ...l, text: value } : l)) })}
            rows={1}
            maxHeight={110}
            maxLength={160}
            aria-label={`${where}, balloon ${n + 1}: what they say`}
            placeholder="What they say"
            className={`${boxBase} min-w-0 flex-1`}
          />
          <button type="button" onClick={() => onChange({ dialogue: lines.filter((_, i) => i !== n) })} aria-label={`Remove balloon ${n + 1} from ${where.toLowerCase()}`} title="Remove this balloon" className={`${tiny} mt-0.5`}>
            <IconClose size={12} />
          </button>
        </div>
      ))}
      <div className="mt-1.5 flex items-start gap-1.5">
        <GrowingText
          value={panel.caption ?? ""}
          onChange={(value) => onChange({ caption: oneLine(value) })}
          rows={1}
          maxHeight={110}
          maxLength={200}
          aria-label={`${where}: caption`}
          placeholder="Caption"
          className={`${boxBase} min-w-0 flex-1`}
        />
        <input
          value={panel.sfx ?? ""}
          onChange={(event) => onChange({ sfx: event.target.value })}
          maxLength={30}
          aria-label={`${where}: sound effect`}
          placeholder="Sound"
          className={`${boxBase} w-[92px] shrink-0 uppercase`}
        />
      </div>
      {(lines.length < MAX_BALLOONS || canRemove) && (
        <div className="mt-1 -mb-1 flex items-center justify-between">
          {lines.length < MAX_BALLOONS ? (
            <button type="button" onClick={() => onChange({ dialogue: [...lines, { speaker: cast[0] ?? "", text: "" }] })} className={`${soft} -ml-1.5`}>
              + Balloon
            </button>
          ) : (
            <span />
          )}
          {canRemove && (
            <button type="button" onClick={onRemove} aria-label={`Remove panel ${number} from ${sheet.toLowerCase()}`} title="Remove this panel (the page is drawn again)" className={`${tiny} -mr-1`}>
              <IconTrash size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---- a sheet -------------------------------------------------------------------

interface SheetProps {
  page: ComicPage;
  /** "Cover", "Page 2", "Back". */
  name: string;
  /** What should change in the drawing. */
  note: string;
  /** Its words or its note differ from the comic as written. */
  changed: boolean;
  /** Panels were added or taken away, so the page is laid out and drawn again. */
  relaid: boolean;
  /** The first panel that does not say what is drawn (-1: none), which holds the run back. */
  blank: number;
  /** Photos chosen for it in the page editor, which only the page editor can send. */
  photos: number;
  /** Pen marks drawn on it in the page editor, which go with its next run. */
  marks: number;
  /** The comic is being drawn. */
  busy: boolean;
  /** This sheet is on its way to the server. */
  sending: boolean;
  /** Something else is. */
  held: boolean;
  copying: boolean;
  onNote(note: string): void;
  onRun(): void;
  /** Go to this sheet in the page editor. */
  onOpen(): void;
}

/** A drawn sheet: the drawing as it is now, what should change in it, and the button that draws it again. */
export function SheetCard({ page, name, note, changed, relaid, blank, photos, marks, busy, sending, held, copying, onNote, onRun, onOpen }: SheetProps) {
  // A page being drawn again keeps showing the drawing it has until the new one arrives.
  const src = page.status !== "failed" ? pageUrl(page, 640) : undefined;
  const pending = page.status === "pending";
  const failed = page.status === "failed";
  return (
    <div>
      <div onDoubleClick={onOpen} title="Double-click to open it in the page editor" className="relative m-1.5 aspect-[2/3] overflow-hidden rounded-[10px] bg-black/40">
        {/* eslint-disable-next-line @next/next/no-img-element -- already sized by the server; the board only needs it shown */}
        {src && <img src={src} alt={`${name} as drawn`} draggable={false} decoding="async" className={`h-full w-full object-cover transition-opacity duration-300 ${pending ? "opacity-35" : ""}`} />}
        {pending && (
          <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 font-mono text-[11px] tracking-[0.16em] text-white uppercase">
            <span className="pulse-dot h-2 w-2 rounded-full bg-accent" aria-hidden />
            Drawing…
          </p>
        )}
        {failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-4 text-center">
            <p className="flex items-center gap-2 font-mono text-[11px] tracking-[0.16em] text-white uppercase">
              <span className="h-2 w-2 rounded-full bg-accent" aria-hidden />
              Not drawn
            </p>
            <p className="text-[12.5px] leading-snug text-white/75">{page.error || "Something went wrong while drawing it. Run it again."}</p>
          </div>
        )}
        {!src && !pending && !failed && <p className="absolute inset-0 grid place-items-center text-[12.5px] text-white/60">No drawing yet</p>}
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${name.toLowerCase()} in the page editor`}
          title="Open in the page editor"
          className="absolute top-1.5 right-1.5 grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white/90 transition-colors hover:bg-black/80 hover:text-white"
        >
          <IconOpen size={15} />
        </button>
      </div>
      <div className="px-2.5 pt-1 pb-2.5">
        <p className={quiet}>Change the drawing</p>
        <GrowingText
          value={note}
          onChange={onNote}
          rows={2}
          maxHeight={140}
          maxLength={1000}
          aria-label={`${name}: what should change in the drawing`}
          placeholder="What should change? Make it night. Pull the camera back."
          className={`${box} mt-1.5`}
        />
        {marks > 0 && (
          <p className="mt-1.5 text-[12px] leading-snug text-white/60">
            {marks} mark{marks === 1 ? "" : "s"} drawn on the page {marks === 1 ? "goes" : "go"} with this{note.trim() ? "." : ": say what should change there."}
          </p>
        )}
        {photos > 0 && (
          <p className="mt-1.5 text-[12px] leading-snug text-white/60">
            {photos} photo{photos === 1 ? " waits" : "s wait"} in the page editor. Run it there to draw from {photos === 1 ? "it" : "them"}.
          </p>
        )}
        <button
          type="button"
          onClick={onRun}
          disabled={busy || sending || held || blank >= 0}
          className={`mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-full font-mono text-[11px] tracking-[0.14em] uppercase transition-opacity disabled:opacity-35 ${
            changed ? "bg-accent text-white hover:opacity-90" : "bg-white/10 text-white hover:bg-white/15"
          }`}
        >
          <IconRedraw size={15} />
          {busy ? "Drawing" : sending ? (copying ? "Making your copy" : "Sending") : copying ? (changed ? "Apply to my copy" : "Redraw in my copy") : changed ? "Apply and redraw" : "Redraw"}
        </button>
        <p className="mt-1.5 text-[12px] leading-snug text-white/60">
          {busy
            ? "It can be changed again as soon as this finishes."
            : blank >= 0
              ? `Say what is drawn in panel ${blank + 1} first.`
              : copying
                ? "A copy is made for you first. The original is not touched."
                : relaid
                  ? "Panels were added or taken away: the page is drawn again."
                  : changed
                    ? "Only what you changed is redone; the rest of the page stays."
                    : "A new take on the same page."}
        </p>
      </div>
    </div>
  );
}
