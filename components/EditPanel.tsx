"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { useAttachments } from "@/lib/attachments";
import { drawnBy, houseOf, housesFor, type DrawnBy } from "@/lib/artists";
import { api, pageLabel } from "@/lib/client";
import { EMPTY, panelsMoved, wordsChanged as wordsDiffer, writtenFor, type Draft } from "@/lib/drafts";
import { carryDrafts, changeDraft, changeTarget, draftKey, sendDraft, useDrafts, useScript } from "@/lib/editing";
import { MAX_BALLOONS, MAX_PANELS } from "@/lib/edits";
import { PHOTOS_PER_SHEET } from "@/lib/plan";
import type { Comic, ComicPage, ScriptPanel, StudioInfo } from "@/lib/types";
import { AdminModels } from "./AdminModels";
import { GrowingText } from "./GrowingText";
import { IconBoard, IconClose, IconLock, IconNext, IconPhoto, IconPlus, IconPrev, IconRedraw, IconTrash, IconUndo } from "./icons";

interface Props {
  ref?: Ref<HTMLElement>;
  comic: Comic;
  page: ComicPage | undefined;
  info: StudioInfo;
  admin: boolean;
  /** Beside the comic on a wide screen; a sheet rising from the bottom on a narrow one. */
  docked: boolean;
  /** How many marks are drawn on the page right now. */
  marks: [number, number][][];
  onUndoMark(): void;
  onClearMarks(): void;
  canPrev: boolean;
  canNext: boolean;
  onPrev(): void;
  onNext(): void;
  onClose(): void;
  /** A change went through: the comic as the server now has it. */
  onChanged(comic: Comic): void;
  onRemoveComic(): void;
  /** Its maker locked it and this is someone else: every change goes into a copy of their own. */
  copying: boolean;
  /** This device made it (or the admin is signed in), so it may be locked and unlocked here. */
  mine: boolean;
  /** A copy was made and changed instead of this comic: the copy, to open. */
  onCopied(comic: Comic): void;
  /** Open the whole comic as a board of connected cards. */
  onBoard(): void;
}

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em] text-mute";
const boxBase =
  "rounded-lg border border-line bg-white/70 px-2.5 py-1.5 text-base leading-snug outline-none placeholder:text-mute focus:border-ink sm:text-[13.5px]";
/** A box as wide as its row; in a row of several, each says its own width. */
const box = `${boxBase} w-full`;
const round = "grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink hover:bg-ink/5 disabled:pointer-events-none disabled:opacity-25";
const soft = "h-9 rounded-full px-3 text-[12.5px] text-mute hover:bg-ink/5 hover:text-ink disabled:pointer-events-none disabled:opacity-40";

/**
 * Changing a comic after it is made, one sheet at a time: redraw it, say what
 * should change (and circle it on the page), reword any balloon or caption,
 * build it around a photo, add pages to the book, or take a page out.
 */
export function EditPanel({
  ref,
  comic,
  page,
  info,
  admin,
  docked,
  marks,
  onUndoMark,
  onClearMarks,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onClose,
  onChanged,
  onRemoveComic,
  copying,
  mine,
  onCopied,
  onBoard,
}: Props) {
  const files = useAttachments(info.storage);
  const drafts = useDrafts();
  const [sending, setSending] = useState(false);
  const [locking, setLocking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState<{ count: number; note: string; photos: string[] }>({ count: 2, note: "", photos: [] });
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [model, setModel] = useState<string[]>([]);
  /** Which house redraws: the one that drew this sheet unless someone picks the other. */
  const [house, setHouse] = useState<DrawnBy | null>(null);
  /** On a phone the panel opens on one box: what should change. The words, panels and pages fold out. */
  const [deep, setDeep] = useState(false);
  const pagePicker = useRef<HTMLInputElement>(null);
  const morePicker = useRef<HTMLInputElement>(null);

  const busy = comic.status === "generating";

  // The comic's words: read when the editor opens, and again whenever a run finishes (pages may have been added).
  const { script, loaded } = useScript(comic.id, busy);
  const key = page ? draftKey(comic.id, page.id) : "";
  const draft = drafts[key] ?? EMPTY;
  const change = (next: Partial<Draft>) => changeDraft(key, next);

  // Moving to another sheet: a remove that was being confirmed belonged to the last one.
  const [shown, setShown] = useState(key);
  if (shown !== key) {
    setShown(key);
    setConfirming(false);
    setError(null);
    setHouse(null);
  }

  const was = writtenFor(script, comic.pages, page);
  const written = was.panels;
  const panels = draft.panels ?? written ?? [];
  const cover = draft.cover ?? was.cover ?? (script ? { title: script.title, blurb: script.cover.blurb, concept: script.cover.concept } : null);
  const back = draft.back ?? was.back ?? script?.back.concept ?? "";

  const wordsChanged = !!page && wordsDiffer(page.kind, draft, was);
  const photos = draft.photos.map((k) => files.list.find((a) => a.key === k)).filter((a) => !!a);
  const photosReady = photos.filter((a) => a.upload);
  const waiting = photos.some((a) => !a.upload && !a.error);
  const note = draft.note.trim();
  const changed = wordsChanged || !!note || photosReady.length > 0;
  const lostMarks = marks.length > 0 && !note;
  // A photo, or panels added or taken away, means the page is laid out and drawn again rather than touched up.
  const redrawn = photosReady.length > 0 || (!!page && panelsMoved(page.kind, draft, was));

  const setPanels = (next: ScriptPanel[]) => change({ panels: next });
  const editPanel = (index: number, patch: Partial<ScriptPanel>) => setPanels(panels.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const cast = script?.characters.map((c) => c.name) ?? [];
  const houses = housesFor(info.keys);
  const own = houseOf(page?.artist ?? comic.artist) ?? houses[0]?.key ?? "openai";
  const chosen = house ?? own;
  // Either house's model, for anyone; with one house only, the comic's own as before.
  const redrawWith = houses.length === 2 ? drawnBy(chosen)[0] : undefined;
  const open = docked || deep;

  // On someone else's locked comic, a change goes into a copy made at that moment.
  const target = () => changeTarget(comic.id, copying);
  /** A change went through. When it went into a copy, the other sheets' unsent changes go there too. */
  const landed = (fresh: Comic, copied: boolean, sent?: string) => {
    if (!copied) return onChanged(fresh);
    carryDrafts(comic, fresh, sent);
    onCopied(fresh);
  };

  const apply = async () => {
    if (!page || sending || busy || waiting || lostMarks) return;
    setSending(true);
    setError(null);
    try {
      const { comic: fresh, copied } = await sendDraft({
        comic,
        page,
        draft,
        written: was,
        copying,
        marks,
        uploads: photosReady.map((a) => a.upload).filter((u) => !!u),
        artist: admin ? model[0] : redrawWith,
      });
      for (const a of photos) files.remove(a.key);
      onClearMarks();
      landed(fresh, copied, page.id);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(false);
    }
  };
  // The text boxes on the page send their changes the same way (see LetterLayer).
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  useEffect(() => {
    const go = () => void applyRef.current();
    window.addEventListener("edit-apply", go);
    return () => window.removeEventListener("edit-apply", go);
  }, []);

  const setLocked = async (locked: boolean) => {
    if (locking) return;
    setLocking(true);
    setError(null);
    try {
      const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${comic.id}/lock`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locked }),
      });
      onChanged(fresh);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setLocking(false);
    }
  };

  const morePhotos = more.photos.map((k) => files.list.find((a) => a.key === k)).filter((a) => !!a);
  const moreWaiting = morePhotos.some((a) => !a.upload && !a.error);

  const addPages = async () => {
    if (adding || busy || moreWaiting) return;
    setAdding(true);
    setError(null);
    try {
      const { id, copied } = await target();
      const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${id}/extend`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: more.note.trim(),
          pages: more.count,
          uploads: morePhotos.filter((a) => a.upload).map((a) => a.upload),
          links: [],
        }),
      });
      for (const a of morePhotos) files.remove(a.key);
      setMore({ count: more.count, note: "", photos: [] });
      landed(fresh, copied);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setAdding(false);
    }
  };

  const removePage = async () => {
    if (!page || busy) return;
    setError(null);
    try {
      const { id, copied } = await target();
      const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${id}/pages/${page.id}`, { method: "DELETE" });
      setConfirming(false);
      landed(fresh, copied);
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  const thumbs = (list: typeof photos, onRemove: (key: string) => void) =>
    list.map((a) => (
      <span key={a.key} className={`relative block h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-ink/5 ring-1 ${a.error ? "ring-accent" : "ring-line"}`} title={a.error ?? a.file.name}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview, nothing to optimise */}
        {a.preview && <img src={a.preview} alt={a.file.name} className={`h-full w-full object-cover ${a.upload ? "" : "opacity-50"}`} />}
        <button
          type="button"
          onClick={() => {
            files.remove(a.key);
            onRemove(a.key);
          }}
          aria-label={`Remove ${a.file.name}`}
          className="absolute top-0.5 right-0.5 grid h-5 w-5 place-items-center rounded-full bg-ink/70 text-paper"
        >
          <IconClose size={10} />
        </button>
      </span>
    ));

  const label = page ? pageLabel(comic, page) : "";
  const pending = page?.status === "pending";

  return (
    <aside
      ref={ref}
      role="dialog"
      aria-label={`Edit ${label.toLowerCase() || "this comic"}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void apply();
        // Typing here should never turn pages on the stage behind.
        event.stopPropagation();
      }}
      className={`edit-panel fixed z-30 flex flex-col bg-paper ring-1 ring-line ${
        docked
          ? "top-0 right-0 bottom-0 w-[400px] shadow-[-24px_0_60px_-40px_rgb(0_0_0/0.45)]"
          : "inset-x-0 bottom-0 max-h-[56dvh] rounded-t-2xl shadow-[0_-18px_50px_-24px_rgb(0_0_0/0.45)]"
      }`}
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-line py-2 pr-2 pl-3">
        <button type="button" onClick={onPrev} disabled={!canPrev} aria-label="Previous page" title="Previous page" className={round}>
          <IconPrev size={18} />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className={quiet}>Editing</p>
          <p className="truncate font-display text-[17px] leading-tight uppercase tracking-wide">{label || comic.title}</p>
        </div>
        <button type="button" onClick={onNext} disabled={!canNext} aria-label="Next page" title="Next page" className={round}>
          <IconNext size={18} />
        </button>
        <button type="button" onClick={onBoard} aria-label="Open the board: the whole comic as connected cards" title="Board: the whole comic as connected cards" className={round}>
          <IconBoard size={18} />
        </button>
        <button type="button" onClick={onClose} aria-label="Done editing" title="Done editing" className={round}>
          <IconClose size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-4">
        {copying && (
          <p className="flex items-start gap-2 rounded-lg bg-ink/5 px-3 py-2 text-[13px] leading-snug">
            <span className="mt-0.5 shrink-0">
              <IconLock size={15} />
            </span>
            <span>Its maker locked this comic. Change anything you like: it goes into a copy that is yours, and this one stays as it is.</span>
          </p>
        )}
        {busy && (
          <p className="rounded-lg bg-ink/5 px-3 py-2 text-[13px] leading-snug">
            {pending ? "This page is being drawn." : "The comic is being drawn."} Keep writing; your changes can go in as soon as it finishes.
          </p>
        )}

        {page && (
          <section>
            <p className={quiet}>Change the drawing</p>
            <GrowingText
              value={draft.note}
              onChange={(value) => change({ note: value })}
              rows={2}
              maxHeight={160}
              maxLength={1000}
              aria-label="What should change"
              placeholder="What should change? Make it night. Give her a red coat. Pull the camera back."
              className={`${box} mt-2`}
            />
            <p className="mt-1.5 flex min-h-7 items-center gap-2 text-[12.5px] leading-snug text-mute">
              {marks.length > 0 ? (
                <>
                  <span className={lostMarks ? "text-accent" : ""}>
                    {marks.length} mark{marks.length === 1 ? "" : "s"} on the page{lostMarks ? ": say what should change there." : "."}
                  </span>
                  <button type="button" onClick={onUndoMark} aria-label="Undo the last mark" title="Undo the last mark" className="grid h-7 w-7 place-items-center rounded-full text-ink hover:bg-ink/5">
                    <IconUndo size={15} />
                  </button>
                </>
              ) : (
                page.status === "ready" && "Circle or tap the part you mean, right on the page."
              )}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {thumbs(photos, (gone) => change({ photos: draft.photos.filter((k) => k !== gone) }))}
              {photos.length < PHOTOS_PER_SHEET && (
                <button
                  type="button"
                  onClick={() => pagePicker.current?.click()}
                  className="flex h-14 items-center gap-2 rounded-lg border border-dashed border-line px-3 text-[12.5px] text-mute hover:border-ink hover:text-ink"
                >
                  <IconPhoto size={18} />
                  {photos.length ? "Another" : "Draw it from a photo"}
                </button>
              )}
            </div>
            <input
              ref={pagePicker}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                const room = PHOTOS_PER_SHEET - draft.photos.length;
                const fresh = files.add([...(event.target.files ?? [])].slice(0, room), (file) => file.type.startsWith("image/"));
                change({ photos: [...draft.photos, ...fresh.map((a) => a.key)] });
                event.target.value = "";
              }}
            />
            {admin ? (
              <div className="mt-3">
                <AdminModels value={model} onChange={setModel} multiple={false} />
              </div>
            ) : (
              houses.length === 2 && (
                <div className="mt-3 flex items-center gap-3">
                  <span className={`${quiet} shrink-0`}>Redraw with</span>
                  <div className="flex flex-1 rounded-full bg-ink/5 p-0.5" role="group" aria-label="Which model redraws it">
                    {houses.map((h) => (
                      <button
                        key={h.key}
                        type="button"
                        aria-pressed={chosen === h.key}
                        onClick={() => setHouse(h.key)}
                        title={h.key === own ? `${h.name} drew this page` : `Redraw with ${h.name} instead`}
                        className={`h-8 flex-1 rounded-full px-2 text-[12.5px] transition-colors ${chosen === h.key ? "bg-white text-ink shadow-[0_1px_3px_rgb(0_0_0/0.15)]" : "text-mute hover:text-ink"}`}
                      >
                        {h.name}
                        {h.key === own ? " · its own" : ""}
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}
          </section>
        )}

        {!docked && (
          <button
            type="button"
            onClick={() => setDeep((v) => !v)}
            aria-expanded={deep}
            className={`${quiet} -mt-2 flex h-9 items-center gap-1.5 hover:text-ink`}
          >
            {deep ? "Just the change" : page?.kind === "page" ? "Words, panels and pages" : "Words and pages"}
            <span aria-hidden className={`transition-transform ${deep ? "rotate-180" : ""}`}>
              ▾
            </span>
          </button>
        )}

        {open && (
          <>
        {page && !loaded && <p className="text-[13px] text-mute">Fetching the words…</p>}

        {page?.kind === "page" && written && (
          <section>
            <p className={quiet}>Words</p>
            <datalist id="comic-cast">
              {cast.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <ol className="mt-2 space-y-3">
              {panels.map((panel, index) => (
                <li key={index} className="rounded-xl bg-white/60 p-2.5 ring-1 ring-line">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink">Panel {index + 1}</span>
                    {panels.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPanels(panels.filter((_, i) => i !== index))}
                        aria-label={`Remove panel ${index + 1}`}
                        title="Remove this panel (the page is drawn again)"
                        className="grid h-7 w-7 place-items-center rounded-full text-mute hover:bg-ink/5 hover:text-ink"
                      >
                        <IconClose size={12} />
                      </button>
                    )}
                  </div>
                  <GrowingText
                    value={panel.action}
                    onChange={(value) => editPanel(index, { action: value })}
                    rows={2}
                    maxHeight={140}
                    maxLength={400}
                    aria-label={`Panel ${index + 1}: what is drawn`}
                    placeholder="What is drawn in this panel?"
                    className={`${box} mt-1.5`}
                  />
                  {(panel.dialogue ?? []).map((line, n) => (
                    <div key={n} className="mt-1.5 flex items-start gap-1.5">
                      <input
                        value={line.speaker}
                        onChange={(event) => editPanel(index, { dialogue: panel.dialogue.map((l, i) => (i === n ? { ...l, speaker: event.target.value } : l)) })}
                        list="comic-cast"
                        maxLength={40}
                        aria-label={`Panel ${index + 1}, balloon ${n + 1}: who speaks`}
                        placeholder="Who"
                        className={`${boxBase} w-[92px] shrink-0 font-medium uppercase`}
                      />
                      <GrowingText
                        value={line.text}
                        onChange={(value) => editPanel(index, { dialogue: panel.dialogue.map((l, i) => (i === n ? { ...l, text: value } : l)) })}
                        rows={1}
                        maxHeight={110}
                        maxLength={160}
                        aria-label={`Panel ${index + 1}, balloon ${n + 1}: what they say`}
                        placeholder="What they say"
                        className={`${boxBase} min-w-0 flex-1`}
                      />
                      <button
                        type="button"
                        onClick={() => editPanel(index, { dialogue: panel.dialogue.filter((_, i) => i !== n) })}
                        aria-label={`Remove balloon ${n + 1} from panel ${index + 1}`}
                        title="Remove this balloon"
                        className="mt-0.5 grid h-8 w-7 shrink-0 place-items-center rounded-full text-mute hover:bg-ink/5 hover:text-ink"
                      >
                        <IconClose size={12} />
                      </button>
                    </div>
                  ))}
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      value={panel.caption ?? ""}
                      onChange={(event) => editPanel(index, { caption: event.target.value })}
                      maxLength={200}
                      aria-label={`Panel ${index + 1}: caption`}
                      placeholder="Caption"
                      className={`${boxBase} min-w-0 flex-1`}
                    />
                    <input
                      value={panel.sfx ?? ""}
                      onChange={(event) => editPanel(index, { sfx: event.target.value })}
                      maxLength={30}
                      aria-label={`Panel ${index + 1}: sound effect`}
                      placeholder="Sound"
                      className={`${boxBase} w-[92px] shrink-0 uppercase`}
                    />
                  </div>
                  {(panel.dialogue ?? []).length < MAX_BALLOONS && (
                    <button
                      type="button"
                      onClick={() => editPanel(index, { dialogue: [...(panel.dialogue ?? []), { speaker: cast[0] ?? "", text: "" }] })}
                      className="mt-1 h-8 rounded-full px-2 text-[12.5px] text-mute hover:bg-ink/5 hover:text-ink"
                    >
                      + Balloon
                    </button>
                  )}
                </li>
              ))}
            </ol>
            {panels.length < MAX_PANELS && (
              <button
                type="button"
                onClick={() => setPanels([...panels, { shot: "medium shot", action: "", dialogue: [] }])}
                title="Add a panel (the page is drawn again)"
                className={`${soft} mt-2`}
              >
                + Panel
              </button>
            )}
          </section>
        )}

        {page?.kind === "cover" && cover && (
          <section className="space-y-2">
            <p className={quiet}>Words</p>
            <input
              value={cover.title}
              onChange={(event) => change({ cover: { ...cover, title: event.target.value } })}
              maxLength={60}
              aria-label="Title"
              placeholder="Title"
              className={`${box} font-display text-[20px] uppercase tracking-wide sm:text-[20px]`}
            />
            <input
              value={cover.blurb}
              onChange={(event) => change({ cover: { ...cover, blurb: event.target.value } })}
              maxLength={80}
              aria-label="Cover line"
              placeholder="A line on the cover (optional)"
              className={box}
            />
            <GrowingText
              value={cover.concept}
              onChange={(value) => change({ cover: { ...cover, concept: value } })}
              rows={3}
              maxHeight={180}
              maxLength={600}
              aria-label="What the cover shows"
              placeholder="What the cover shows"
              className={box}
            />
          </section>
        )}

        {page?.kind === "back" && script && (
          <section>
            <p className={quiet}>What it shows</p>
            <GrowingText
              value={back}
              onChange={(value) => change({ back: value })}
              rows={3}
              maxHeight={180}
              maxLength={600}
              aria-label="What the back cover shows"
              placeholder="What the back cover shows"
              className={`${box} mt-2`}
            />
          </section>
        )}

        <section className="border-t border-line pt-5">
          <p className={quiet}>Keep the story going</p>
          <div className="mt-2 flex items-center gap-1.5">
            <span className="text-[13px] text-mute">Add</span>
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={more.count === n}
                aria-label={`${n} more page${n === 1 ? "" : "s"}`}
                onClick={() => setMore({ ...more, count: n })}
                className={`h-9 min-w-9 rounded-full border px-2.5 font-mono text-[12px] ${more.count === n ? "border-ink bg-ink text-paper" : "border-line hover:border-mute"}`}
              >
                {n}
              </button>
            ))}
            <span className="text-[13px] text-mute">page{more.count === 1 ? "" : "s"} at the end</span>
          </div>
          <GrowingText
            value={more.note}
            onChange={(value) => setMore({ ...more, note: value })}
            rows={2}
            maxHeight={160}
            maxLength={6000}
            aria-label="What happens next"
            placeholder="What happens next? Leave it empty and the story carries on by itself."
            className={`${box} mt-2`}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {thumbs(morePhotos, (gone) => setMore((now) => ({ ...now, photos: now.photos.filter((k) => k !== gone) })))}
            <button
              type="button"
              onClick={() => morePicker.current?.click()}
              aria-label="Add photos for the new pages"
              title="Add photos for the new pages"
              className="grid h-14 w-14 place-items-center rounded-lg border border-dashed border-line text-mute hover:border-ink hover:text-ink"
            >
              <IconPhoto size={18} />
            </button>
            <button
              type="button"
              onClick={() => void addPages()}
              disabled={adding || busy || moreWaiting}
              className="ml-auto flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] text-paper transition-opacity disabled:opacity-35"
            >
              <IconPlus size={16} />
              {adding ? "Adding" : `Add ${more.count} page${more.count === 1 ? "" : "s"}`}
            </button>
          </div>
          <input
            ref={morePicker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              const fresh = files.add([...(event.target.files ?? [])].slice(0, 6 - more.photos.length), (file) => file.type.startsWith("image/"));
              setMore((now) => ({ ...now, photos: [...now.photos, ...fresh.map((a) => a.key)] }));
              event.target.value = "";
            }}
          />
        </section>

        {mine && (
          <section className="flex items-center gap-3 border-t border-line pt-4">
            <span className="shrink-0 text-ink">
              <IconLock size={18} open={!comic.locked} />
            </span>
            <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-mute">
              {comic.locked ? "Locked. Others can read it and change a copy of their own; this one only changes for you." : "Anyone can change this comic. Lock it and they change a copy instead."}
            </p>
            <button
              type="button"
              role="switch"
              aria-checked={!!comic.locked}
              aria-label="Lock this comic"
              onClick={() => void setLocked(!comic.locked)}
              disabled={locking}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${comic.locked ? "bg-ink" : "bg-ink/15"}`}
            >
              <span className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-paper shadow transition-transform ${comic.locked ? "translate-x-5" : ""}`} />
            </button>
          </section>
        )}

        <section className="flex flex-wrap items-center gap-1 border-t border-line pt-3">
          {page?.kind === "page" &&
            (confirming ? (
              <>
                <span className="px-1 text-[13px]">Remove {label.split(" of ")[0].toLowerCase()}?</span>
                <button type="button" onClick={() => void removePage()} disabled={busy} className={`${soft} text-accent hover:bg-accent/10 hover:text-accent`}>
                  Remove
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={soft}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} disabled={busy} className={`${soft} flex items-center gap-1.5`}>
                <IconTrash size={15} />
                Remove this page
              </button>
            ))}
          {!confirming && !copying && (
            <button type="button" onClick={onRemoveComic} disabled={busy} className={`${soft} ml-auto`}>
              Remove comic
            </button>
          )}
        </section>
          </>
        )}
      </div>

      {page && (
        <footer className="shrink-0 border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && (
            <p className="mb-2 text-[13px] leading-snug text-accent" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => void apply()}
            disabled={sending || busy || waiting || lostMarks}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink font-mono text-[12px] uppercase tracking-[0.16em] text-paper transition-opacity disabled:opacity-35"
          >
            <IconRedraw size={17} />
            {busy ? "Drawing" : sending ? (copying ? "Making your copy" : "Sending") : waiting ? "Sending photo" : copying ? (changed ? "Apply to my copy" : "Redraw in my copy") : changed ? "Apply and redraw" : "Redraw this page"}
          </button>
          <p className="mt-1.5 text-center text-[12px] text-mute">
            {busy
              ? "It can be changed again as soon as this finishes."
              : lostMarks
                ? "Say what should change where you marked, or undo the mark."
                : copying
                  ? "A copy is made for you first. The original is not touched."
                  : redrawn
                  ? "The page is drawn again, around what you added."
                  : changed
                    ? "Only what you changed is redone; the rest of the page stays."
                    : "A new take on the same page."}
          </p>
        </footer>
      )}
    </aside>
  );
}
