"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { drawnBy, getArtist, housesFor, type DrawnBy } from "@/lib/artists";
import { useAttachments, type Attachment } from "@/lib/attachments";
import { api } from "@/lib/client";
import {
  addPage,
  boardTouched,
  buildRequest,
  canStart,
  forgetPhoto,
  MAX_PAGES,
  movePage,
  newBoard,
  PHOTOS_PER_SHEET,
  placePhoto,
  removePage,
  setNote,
  unplacePhoto,
  type Board,
  type Slot,
} from "@/lib/compose";
import { DEFAULT_ERA, ERAS, getEra } from "@/lib/eras";
import { markMade, rememberKey } from "@/lib/local";
import { newPairId } from "@/lib/pair";
import { useSession } from "@/lib/session";
import { upsertComic } from "@/lib/store";
import type { Comic, StudioInfo } from "@/lib/types";
import { asLink, kindOf } from "@/lib/uploads";
import { AdminModels } from "./AdminModels";
import { GrowingText } from "./GrowingText";
import { IconClose, IconNext, IconPlus, IconPrev } from "./icons";

export interface ComposerHandle {
  /** Open the creator, inside the tap that asked for it. With a house, it opens with that house chosen to draw. */
  open(by?: DrawnBy): void;
}

interface Props {
  ref?: Ref<ComposerHandle>;
  open: boolean;
  info: StudioInfo;
  onOpen(): void;
  onClose(): void;
  /** Comics were started: the one to open, and any others started with it (one for each model chosen). */
  /** `missed`: why one of the comics asked for could not be started, when the others were. */
  onStarted(comic: Comic, also: Comic[], missed?: string): void;
}

const quiet = "font-mono text-[10.5px] uppercase tracking-[0.16em] text-mute";
const field =
  "w-full rounded-lg border border-line bg-white/70 px-3 py-2 text-base outline-none placeholder:text-mute focus:border-ink sm:text-[14px]";

/** A new board always has the same sheet names, so the server and the browser agree on them. */
function freshBoard(): Board {
  let n = 0;
  return newBoard(() => `sheet-${(n += 1)}`);
}
let added = 0;
/** Pages added later (only ever in the browser) are numbered on their own. */
const addedKey = () => `added-${(added += 1)}`;

/** A thin ring that fills as a file uploads. */
function ProgressRing({ value }: { value: number }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 24 24" className="absolute inset-0 m-auto h-7 w-7 -rotate-90" aria-hidden>
      <circle cx="12" cy="12" r={r} fill="none" stroke="rgb(255 255 255 / 0.55)" strokeWidth="3" />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke="white"
        strokeWidth="3"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value)}
        className="transition-[stroke-dashoffset] duration-200"
      />
    </svg>
  );
}

/**
 * Making a comic: a title, the story at whatever length, photos and files, and
 * a board of the book's sheets to put photos and notes on. Nothing starts until
 * Make is pressed; with only a title or one photo it is still a full short book.
 */
export function Composer({ ref, open, info, onOpen, onClose, onStarted }: Props) {
  const files = useAttachments(info.storage);
  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [era, setEra] = useState(DEFAULT_ERA);
  const [links, setLinks] = useState<string[]>([]);
  const [linkDraft, setLinkDraft] = useState("");
  const [board, setBoard] = useState<Board>(freshBoard);
  /** A photo picked up by a tap, waiting for the sheet it goes on. */
  const [held, setHeld] = useState<string | null>(null);
  /** A photo being dragged with the mouse, and the sheet under it. */
  const [drag, setDrag] = useState<{ key: string; x: number; y: number; over: string | null } | null>(null);
  const { admin } = useSession();
  /** Admin only: the models to draw with; more than one makes one comic per model. */
  const [models, setModels] = useState<string[]>(() => drawnBy("both"));
  /** Everyone: which house draws it, or both (two comics at once, one from each). */
  const [by, setBy] = useState<DrawnBy>("both");
  /** On a phone: the page-by-page board, links and the full model list, folded away until asked for. */
  const [extra, setExtra] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** The sheet the file picker was opened for, if any. */
  const pickFor = useRef<string | null>(null);
  const titleBox = useRef<HTMLInputElement>(null);
  const storyBox = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    open(choice) {
      if (choice) {
        setBy(choice);
        // The admin's own list follows, so the offer means the same for them.
        setModels(drawnBy(choice));
      }
      onOpen();
    },
  }));

  // On a computer, opening it puts the caret in the title. (On a phone that would throw the keyboard up.)
  useEffect(() => {
    if (open && window.matchMedia("(pointer: fine)").matches) titleBox.current?.focus();
  }, [open]);

  const addFiles = useCallback(
    (picked: File[], onto?: string | null) => {
      const fresh = files.add(picked);
      if (!fresh.length) return;
      setError(null);
      onOpen();
      if (!onto) return;
      const photos = fresh.filter((a) => a.file.type.startsWith("image/"));
      setBoard((now) => photos.reduce((next, a) => placePhoto(next, onto, a.key), now));
    },
    [files, onOpen],
  );

  const addLink = useCallback(
    (value: string): boolean => {
      const link = asLink(value);
      if (!link) return false;
      setLinks((list) => (list.includes(link) ? list : [...list, link].slice(0, 6)));
      onOpen();
      return true;
    },
    [onOpen],
  );

  // Files can be dropped anywhere on the page, whether or not the creator is up; onto a sheet places them there.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(depth - 1, 0);
      if (!depth) setDragging(false);
    };
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const onto = (event.target as Element | null)?.closest?.("[data-slot]")?.getAttribute("data-slot");
      addFiles([...(event.dataTransfer?.files ?? [])], onto);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [addFiles]);

  // Pasting a picture anywhere attaches it; pasting a link outside a text box adds it.
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-keep-paste]")) return;
      const pasted = [...(event.clipboardData?.files ?? [])];
      if (pasted.length) {
        event.preventDefault();
        addFiles(pasted);
        return;
      }
      const typing = target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";
      if (!typing && addLink(event.clipboardData?.getData("text") ?? "")) event.preventDefault();
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [addFiles, addLink]);

  const reset = () => {
    files.clear();
    setTitle("");
    setStory("");
    setLinks([]);
    setLinkDraft("");
    setBoard(freshBoard());
    setHeld(null);
    setError(null);
  };

  const removeFile = (key: string) => {
    files.remove(key);
    setBoard((now) => forgetPhoto(now, key));
    setHeld((now) => (now === key ? null : now));
  };

  const place = (slot: string, photo: string) => {
    setBoard((now) => placePhoto(now, slot, photo));
    setHeld(null);
  };

  const byKey = useMemo(() => new Map(files.list.map((a) => [a.key, a])), [files.list]);
  const placedOn = (key: string) => [board.cover, ...board.pages, board.back].filter((s) => s.photos.includes(key)).length;
  const draftLink = asLink(linkDraft);
  const allLinks = draftLink && !links.includes(draftLink) ? [...links, draftLink] : links;
  const draft = { title, story, era, links: allLinks, files: files.list, board };
  const canMake = canStart(draft, files.uploading) && !busy && info.hasKey;
  const hasVideo = files.list.some((a) => a.file.type.startsWith("video/"));
  const touched = boardTouched(board);
  // The houses this server can draw with. With both, a visitor picks one, or has each draw the story.
  const houses = housesFor(info.keys);
  const choice: DrawnBy = houses.length === 2 ? by : (houses[0]?.key ?? "openai");
  const runs: (string | undefined)[] = admin ? models : houses.length ? drawnBy(choice) : [undefined];
  const started = !!title || !!story || files.list.length > 0 || links.length > 0 || touched;

  const submit = async () => {
    if (!canMake) return;
    setBusy(true);
    setError(null);
    try {
      const body = buildRequest(draft);
      // A run drawn by both models is one pair: the two comics know each other, to be compared.
      const pair = runs.length === 2 ? newPairId() : undefined;
      // Each model chosen gets a run of its own: its own script, its own drawings, side by side.
      // One failing to start must not lose the other, which is already being made.
      const settled = await Promise.allSettled(
        runs.map((artist) =>
          api<{ comic: Comic; maker?: string }>("/api/generate", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ...body, artist, ...(pair ? { pair } : {}) }),
          }),
        ),
      );
      const results = settled.flatMap((run) => (run.status === "fulfilled" ? [run.value] : []));
      const failed = settled.find((run): run is PromiseRejectedResult => run.status === "rejected");
      for (const { comic: each, maker } of results) {
        markMade(each.id);
        if (maker) rememberKey(each.id, maker);
      }
      if (!results.length) throw failed?.reason ?? new Error("The comic could not be started.");
      for (const { comic: each } of results.slice(1)) upsertComic(each);
      reset();
      onStarted(
        results[0].comic,
        results.slice(1).map((r) => r.comic),
        failed ? ((failed.reason as Error)?.message ?? "It could not be started.") : undefined,
      );
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Dragging a photo with the mouse: it follows the pointer and lands on the sheet under it.
  // (A press without a drag picks it up instead, which is also how it works by touch.)
  const startDrag = (event: React.PointerEvent, key: string) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const from = { x: event.clientX, y: event.clientY };
    let live = false;
    const sheetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[data-slot]")?.getAttribute("data-slot") ?? null;
    const move = (e: PointerEvent) => {
      if (!live && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return;
      live = true;
      setDrag({ key, x: e.clientX, y: e.clientY, over: sheetAt(e.clientX, e.clientY) });
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDrag(null);
      if (!live) return;
      // The click that follows a drag must not also pick the photo up.
      window.addEventListener("click", (click) => click.stopPropagation(), { capture: true, once: true });
      const onto = e.type === "pointerup" ? sheetAt(e.clientX, e.clientY) : null;
      if (onto) place(onto, key);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const chosen = getEra(era);
  const armed = held ?? drag?.key ?? null;
  const count = board.pages.length;

  const sheet = (slot: Slot, label: string, ask: string, story?: { index: number }) => (
    <SheetCard
      key={slot.key}
      slot={slot}
      label={label}
      ask={ask}
      photos={slot.photos.map((key) => byKey.get(key)).filter((a): a is Attachment => !!a)}
      armed={!!armed && !slot.photos.includes(armed) && slot.photos.length < PHOTOS_PER_SHEET}
      over={drag?.over === slot.key}
      onNote={(note) => setBoard((now) => setNote(now, slot.key, note))}
      onPlace={held ? () => place(slot.key, held) : undefined}
      onUnplace={(key) => setBoard((now) => unplacePhoto(now, slot.key, key))}
      onPick={() => {
        pickFor.current = slot.key;
        picker.current?.click();
      }}
      onRemove={story && count > 1 ? () => setBoard((now) => removePage(now, slot.key)) : undefined}
      onLeft={story && story.index > 0 ? () => setBoard((now) => movePage(now, slot.key, -1)) : undefined}
      onRight={story && story.index < count - 1 ? () => setBoard((now) => movePage(now, slot.key, 1)) : undefined}
    />
  );

  return (
    <>
      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-3xl border-2 border-dashed border-ink/60 bg-stage/70 backdrop-blur-md">
          <p className="font-display text-4xl uppercase tracking-wide">Drop it in</p>
        </div>
      )}

      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          addFiles([...(event.target.files ?? [])], pickFor.current);
          pickFor.current = null;
          event.target.value = "";
        }}
      />

      <div
        aria-hidden={!open}
        inert={!open}
        data-solo="make"
        className={`fixed inset-0 z-40 transition-opacity duration-200 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <div className="absolute inset-0 bg-ink/25 backdrop-blur-[3px]" onClick={onClose} />
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Make a comic"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              if (held) setHeld(null);
              else onClose();
            }
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit();
            // Typing here should never turn pages on the stage behind.
            event.stopPropagation();
          }}
          className={`composer absolute inset-x-0 bottom-0 top-[max(0.5rem,env(safe-area-inset-top))] flex flex-col overflow-hidden rounded-t-[28px] glass-panel transition-transform duration-300 ease-out sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[min(880px,calc(100dvh-3rem))] sm:w-[min(980px,calc(100vw-3rem))] sm:rounded-3xl ${
            open ? "translate-y-0 sm:-translate-x-1/2 sm:-translate-y-1/2" : "translate-y-8 sm:-translate-x-1/2 sm:-translate-y-[46%]"
          }`}
        >
          <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4 pb-1 sm:px-7 sm:pt-5">
            <p className={quiet}>Make a comic</p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className="-mr-2 grid h-10 w-10 place-items-center rounded-full text-mute hover:bg-ink/5 hover:text-ink"
            >
              <IconClose size={18} />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pt-1 pb-5 sm:space-y-6 sm:px-7 sm:pb-6">
            <div>
              <input
                ref={titleBox}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  // Enter moves on to the story; nothing starts until Make is pressed.
                  if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
                    event.preventDefault();
                    storyBox.current?.focus();
                  }
                }}
                placeholder="Title"
                aria-label="Title"
                maxLength={60}
                className="w-full bg-transparent font-display text-[30px] leading-[1.05] uppercase tracking-wide outline-none placeholder:text-ink/20 sm:text-[44px]"
              />
              <GrowingText
                ref={storyBox}
                value={story}
                onChange={setStory}
                rows={3}
                maxHeight={220}
                maxLength={20000}
                aria-label="Story"
                placeholder="Tell the story: who is in it, what happens, how it ends. Or skip it and let your photos speak."
                className="mt-2 w-full bg-transparent text-base leading-relaxed outline-none placeholder:text-mute sm:text-[15.5px]"
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-3">
                <span className={quiet}>Photos and files</span>
                {files.list.some((a) => a.preview) && (
                  <span className={`text-[12px] text-mute ${extra || held ? "" : "max-sm:hidden"}`}>
                    {held ? "Now tap the page it goes on." : "Drag a photo onto a page, or tap it and then the page."}
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    pickFor.current = null;
                    picker.current?.click();
                  }}
                  className="flex h-14 items-center gap-2 rounded-xl border border-dashed border-line px-4 text-[13.5px] text-mute hover:border-ink hover:text-ink sm:h-16"
                >
                  <IconPlus size={18} />
                  {files.list.length ? "Add more" : "Add photos, video or files"}
                </button>
                {files.list.map((a) => (
                  <div key={a.key} className="group relative">
                    <button
                      type="button"
                      aria-pressed={held === a.key}
                      aria-label={a.preview ? `${a.file.name}: pick up to place on a page` : a.file.name}
                      title={a.error ?? a.file.name}
                      disabled={!a.preview}
                      onPointerDown={(event) => a.preview && startDrag(event, a.key)}
                      onClick={() => setHeld((now) => (now === a.key ? null : a.key))}
                      className={`relative block h-14 w-14 touch-manipulation sm:h-16 sm:w-16 overflow-hidden rounded-xl bg-ink/5 ring-1 transition-transform disabled:cursor-default ${
                        a.error ? "ring-accent" : held === a.key ? "scale-95 ring-2 ring-ink" : "ring-line"
                      } ${drag?.key === a.key ? "opacity-40" : ""}`}
                    >
                      {a.preview ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a local blob preview, nothing to optimise
                        <img src={a.preview} alt="" draggable={false} className="h-full w-full object-cover" />
                      ) : (
                        <span className="grid h-full place-items-center px-1 text-center font-mono text-[9px] uppercase text-mute">{kindOf(a.file)}</span>
                      )}
                      {!a.upload && !a.error && (
                        <span className="absolute inset-0 bg-ink/35">
                          <ProgressRing value={a.progress} />
                        </span>
                      )}
                      {placedOn(a.key) > 0 && (
                        <span className="absolute bottom-1 left-1 rounded-full bg-ink px-1.5 py-0.5 font-mono text-[9px] text-paper">
                          {placedOn(a.key) > 1 ? `on ${placedOn(a.key)}` : "placed"}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFile(a.key)}
                      aria-label={`Remove ${a.file.name}`}
                      title="Remove"
                      className="absolute -top-1.5 -right-1.5 grid h-6 w-6 place-items-center glass rounded-full text-mute hover:text-ink"
                    >
                      <IconClose size={11} />
                    </button>
                  </div>
                ))}
              </div>
              {files.list.find((a) => a.error) && (
                <p className="mt-2 text-[12.5px] text-accent">{files.list.find((a) => a.error)!.error}</p>
              )}
            </div>

            <div className={extra || held ? "" : "max-sm:hidden"}>
              <div className="flex items-baseline justify-between gap-3">
                <span className={quiet}>
                  The book · {count} page{count === 1 ? "" : "s"}
                </span>
                <span className="text-[12px] text-mute">Say what happens where, or leave it to the story.</span>
              </div>
              <div className="-mx-5 mt-2 flex gap-3 overflow-x-auto px-5 pt-1 pb-3 sm:-mx-7 sm:px-7">
                {sheet(board.cover, "Cover", "What is on the cover?")}
                {board.pages.map((page, index) => sheet(page, `Page ${index + 1}`, "What happens here?", { index }))}
                {count < MAX_PAGES && (
                  <button
                    type="button"
                    onClick={() => setBoard((now) => addPage(now, addedKey()))}
                    aria-label="Add a page"
                    title="Add a page"
                    className="grid aspect-[2/3] w-[132px] shrink-0 place-items-center self-start rounded-[5px] border border-dashed border-line text-mute hover:border-ink hover:text-ink sm:w-[148px]"
                  >
                    <span className="flex flex-col items-center gap-1.5 text-[12.5px]">
                      <IconPlus size={20} />
                      Page
                    </span>
                  </button>
                )}
                {sheet(board.back, "Back", "And on the back?")}
              </div>
              {hasVideo && !touched && (
                <p className="text-[12.5px] text-mute">A video sets its own length: the book grows to fit it unless you change the pages here.</p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] sm:gap-6">
              <div className="min-w-0">
                <span className={quiet}>Style · {chosen.years}</span>
                <div className="-mx-5 mt-2 flex gap-1.5 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                  {ERAS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={option.id === era}
                      onClick={() => setEra(option.id)}
                      className={`flex h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-[13px] transition-colors ${option.id === era ? "border-ink bg-white" : "border-line hover:border-mute"}`}
                    >
                      <span className="flex -space-x-1" aria-hidden>
                        {option.swatch.map((colour) => (
                          <span key={colour} className="h-3 w-3 rounded-full border border-paper" style={{ background: colour }} />
                        ))}
                      </span>
                      {option.name}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[12.5px] leading-relaxed text-mute max-sm:hidden">{chosen.blurb}</p>
              </div>

              <div className={`min-w-0 ${extra ? "" : "max-sm:hidden"}`}>
                <span className={quiet}>Links</span>
                <form
                  className="mt-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (addLink(linkDraft)) setLinkDraft("");
                  }}
                >
                  <input
                    value={linkDraft}
                    onChange={(event) => setLinkDraft(event.target.value)}
                    placeholder="Paste a link: article, video, image…"
                    aria-label="Add a link"
                    className={field}
                  />
                </form>
                {links.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {links.map((link) => (
                      <li key={link} className="flex items-center gap-2 font-mono text-[11px] text-mute">
                        <span className="min-w-0 flex-1 truncate">{link.replace(/^https?:\/\//, "")}</span>
                        <button
                          type="button"
                          aria-label="Remove link"
                          title="Remove link"
                          onClick={() => setLinks((list) => list.filter((l) => l !== link))}
                          className="grid h-8 w-8 place-items-center rounded-full hover:bg-ink/5 hover:text-ink"
                        >
                          <IconClose size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {houses.length === 2 && (
              <div className="flex items-center gap-3">
                <span className={`${quiet} shrink-0`}>Drawn by</span>
                <div className="flex min-w-0 flex-1 rounded-full bg-ink/5 p-0.5 sm:max-w-sm" role="group" aria-label="Who draws it">
                  {[...houses.map((h) => ({ key: h.key as DrawnBy, name: h.name, hint: getArtist(h.artist).name })), { key: "both" as DrawnBy, name: "Both", hint: "Two comics at once, one from each" }].map((option) => {
                    const on = admin ? sameModels(models, drawnBy(option.key)) : by === option.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        aria-pressed={on}
                        title={option.hint}
                        onClick={() => {
                          setBy(option.key);
                          if (admin) setModels(drawnBy(option.key));
                        }}
                        className={`h-9 min-w-0 flex-1 rounded-full px-2 text-[13px] transition-colors ${on ? "bg-white text-ink shadow-[0_1px_3px_rgb(0_0_0/0.15)]" : "text-mute hover:text-ink"}`}
                      >
                        {option.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {houses.length === 2 && !admin && (
              <p className="-mt-2 text-[12.5px] leading-snug text-mute max-sm:hidden">
                {by === "both"
                  ? "Two comics are made at the same time from the same story, one drawn by OpenAI and one by Google."
                  : `${getArtist(drawnBy(by)[0]).name}. Pick Both to get one from each and compare.`}
              </p>
            )}

            {admin && (
              <div className={extra ? "" : "max-sm:hidden"}>
                <span className={quiet}>Models · admin{models.length > 1 ? ` · ${models.length} comics` : ""}</span>
                <div className="mt-2">
                  <AdminModels value={models} onChange={setModels} />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setExtra((v) => !v)}
              aria-expanded={extra}
              className={`${quiet} -mt-1 flex h-9 items-center gap-1.5 text-mute hover:text-ink sm:hidden`}
            >
              {extra ? "Fewer options" : admin ? "Pages, links and models" : "Pages and links"}
              <span aria-hidden className={`transition-transform ${extra ? "rotate-180" : ""}`}>
                ▾
              </span>
            </button>
          </div>

          <footer className="flex shrink-0 items-center gap-3 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-4">
            <div className="min-w-0 flex-1">
              {error || !info.hasKey ? (
                <p className="text-[13px] leading-snug text-accent" role="alert">
                  {error ?? "This server cannot draw right now."}
                </p>
              ) : (
                <p className="truncate text-[13px] text-mute">
                  {hasVideo && !touched ? "A cover, pages to fit the video, a back cover" : `A cover, ${count} page${count === 1 ? "" : "s"}, a back cover`} ·{" "}
                  {chosen.name}
                  {runs.length > 1 ? ` · ${runs.length} comics` : ""}
                </p>
              )}
            </div>
            {started && !busy && (
              <button type="button" onClick={reset} className={`${quiet} h-11 shrink-0 rounded-full px-3 hover:text-ink`}>
                Start over
              </button>
            )}
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!canMake}
              className={`glass-cta h-12 shrink-0 rounded-full px-7 font-mono text-[12px] uppercase tracking-[0.16em] transition-[opacity,transform] active:scale-95 disabled:opacity-35 ${busy || files.uploading ? "dither-wave" : ""}`}
            >
              {busy ? "Starting" : files.uploading ? "Sending" : runs.length > 1 ? `Make ${runs.length} comics` : "Make comic"}
            </button>
          </footer>
        </section>
      </div>

      {drag && byKey.get(drag.key)?.preview && (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob preview following the pointer
        <img
          src={byKey.get(drag.key)!.preview}
          alt=""
          className="pointer-events-none fixed z-[60] h-16 w-16 -translate-x-1/2 -translate-y-1/2 rotate-3 rounded-xl object-cover shadow-xl ring-2 ring-paper"
          style={{ left: drag.x, top: drag.y }}
        />
      )}
    </>
  );
}

/** The same models, in any order. */
function sameModels(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((m) => b.includes(m));
}

interface SheetCardProps {
  slot: Slot;
  label: string;
  /** What the note box asks. */
  ask: string;
  photos: Attachment[];
  /** A photo is in hand and could go here. */
  armed: boolean;
  /** A dragged photo is over this sheet right now. */
  over: boolean;
  onNote(note: string): void;
  /** Put the photo in hand here (only while one is held by a tap). */
  onPlace?: () => void;
  onUnplace(key: string): void;
  onPick(): void;
  onRemove?: () => void;
  onLeft?: () => void;
  onRight?: () => void;
}

const tiny = "grid h-7 w-7 place-items-center rounded-full text-mute hover:bg-ink/5 hover:text-ink";

/** One sheet of the book on the board: its photos, laid out like a page, and a note about it. */
function SheetCard({ slot, label, ask, photos, armed, over, onNote, onPlace, onUnplace, onPick, onRemove, onLeft, onRight }: SheetCardProps) {
  const lit = over || (armed && !!onPlace);
  return (
    <div data-slot={slot.key} className="w-[132px] shrink-0 sm:w-[148px]">
      <div
        className={`relative aspect-[2/3] overflow-hidden rounded-[5px] bg-white shadow-[0_1px_2px_rgb(0_0_0/0.1),0_10px_22px_-14px_rgb(0_0_0/0.4)] ring-1 transition-[box-shadow,transform] ${
          over ? "scale-[1.03] ring-2 ring-ink" : lit ? "ring-2 ring-ink/60" : "ring-line"
        }`}
      >
        {photos.length > 0 ? (
          <div className={`grid h-full w-full gap-0.5 bg-ink ${photos.length === 3 ? "grid-cols-2 grid-rows-[3fr_2fr]" : photos.length === 2 ? "grid-rows-2" : ""}`}>
            {photos.map((a, i) => (
              <div key={a.key} className={`group relative min-h-0 min-w-0 ${photos.length === 3 && i === 0 ? "col-span-2" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview, nothing to optimise */}
                <img src={a.preview} alt={a.file.name} draggable={false} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => onUnplace(a.key)}
                  aria-label={`Take ${a.file.name} off ${label}`}
                  title="Take off this page"
                  className="absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-ink/70 text-paper opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                >
                  <IconClose size={11} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={onPlace ?? onPick}
            aria-label={onPlace ? `Put the photo on ${label}` : `Add a photo to ${label}`}
            className="grid h-full w-full place-items-center text-mute hover:text-ink"
          >
            <span className="flex flex-col items-center gap-1.5 px-3 text-center text-[11.5px] leading-snug">
              <IconPlus size={18} />
              {lit ? "Put it here" : "Photo"}
            </span>
          </button>
        )}
        {photos.length > 0 && lit && (
          <button
            type="button"
            onClick={onPlace}
            aria-label={`Put the photo on ${label}`}
            className="absolute inset-0 grid place-items-center bg-paper/80 text-[11.5px]"
          >
            Put it here
          </button>
        )}
        <span className="pointer-events-none absolute top-1.5 left-1.5 rounded-full bg-paper/90 px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink ring-1 ring-line">
          {label}
        </span>
      </div>

      <div className="mt-1 flex h-7 items-center justify-between">
        {photos.length > 0 && photos.length < PHOTOS_PER_SHEET ? (
          <button type="button" onClick={onPick} className="h-7 rounded-full px-1.5 text-[11.5px] text-mute hover:text-ink">
            + photo
          </button>
        ) : (
          <span />
        )}
        <span className="flex items-center">
          {onLeft && (
            <button type="button" onClick={onLeft} aria-label={`Move ${label} earlier`} title="Move earlier" className={tiny}>
              <IconPrev size={14} />
            </button>
          )}
          {onRight && (
            <button type="button" onClick={onRight} aria-label={`Move ${label} later`} title="Move later" className={tiny}>
              <IconNext size={14} />
            </button>
          )}
          {onRemove && (
            <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} title="Remove this page" className={tiny}>
              <IconClose size={13} />
            </button>
          )}
        </span>
      </div>

      <GrowingText
        value={slot.note}
        onChange={onNote}
        rows={2}
        maxHeight={140}
        maxLength={600}
        aria-label={`${label}: ${ask}`}
        placeholder={ask}
        className="w-full rounded-lg border border-line bg-white/70 px-2.5 py-1.5 text-[13px] leading-snug outline-none placeholder:text-mute focus:border-ink max-sm:text-base"
      />
    </div>
  );
}
