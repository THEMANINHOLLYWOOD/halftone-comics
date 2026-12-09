"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ARTISTS, getArtist } from "@/lib/artists";
import {
  blankPanel,
  boardGraph,
  boundsOf,
  briefId,
  changedNodes,
  changedSheets,
  DEFAULT_SIZE,
  layoutBoard,
  liveWires,
  panelId,
  ports,
  rectsOf,
  sheetDraft,
  sheetId,
  sheetName,
  shownPanels,
  STORY,
  wirePath,
  type BoardNode,
  type Point,
  type Size,
} from "@/lib/board";
import { api } from "@/lib/client";
import { panelsMoved, writtenFor } from "@/lib/drafts";
import { carryDrafts, changeDraft, changeTarget, clearDraft, draftKey, sendDraft, useDrafts, useScript } from "@/lib/editing";
import { MAX_PANELS } from "@/lib/edits";
import type { Mark } from "@/lib/marks";
import type { Comic, ComicPage, ScriptPanel } from "@/lib/types";
import { IconClose, IconLock, IconRedraw } from "../icons";
import { Canvas, type CanvasHandle } from "./Canvas";
import { BackBrief, CoverBrief, EmptyBrief, PageBrief, PanelCard, SheetCard, StoryCard } from "./cards";
import { IconBrief, IconPanel, IconSheet, IconStory } from "./icons";
import { NodeFrame } from "./NodeFrame";
import { Wires, type Wire } from "./Wires";

export interface BoardProps {
  comic: Comic;
  admin: boolean;
  /** Its maker locked it and this is someone else: every change goes into a copy of their own. */
  copying: boolean;
  /** The sheet the editor was on when the board opened. */
  pageId?: string;
  onClose(): void;
  /** A change went through: the comic as the server now has it. */
  onChanged(comic: Comic): void;
  /** A copy was made and changed instead of this comic: the copy, to open. */
  onCopied(comic: Comic): void;
  /** Go to this sheet in the page editor (the board closes). */
  onPage(pageId: string): void;
  /** Pen marks drawn on `pageId`'s sheet in the page editor: they go with that sheet's run, as they would from there. */
  marks?: Mark[];
  onClearMarks?: () => void;
}

const FIELDS = "input, textarea, select";
/** About how much taller the story's card gets when its add-pages form opens. */
const ADD_FORM_H = 250;
const TABBABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]';
const pill = "pointer-events-auto flex min-h-10 items-center gap-2 rounded-full bg-[#1f1f1f] px-3.5 py-1.5 text-[12.5px] leading-snug text-white/80 shadow-[0_10px_30px_-14px_rgb(0_0_0/0.8)] ring-1 ring-white/10";

/**
 * The whole comic as a board of connected cards: the story, a brief for every
 * sheet, each story page's panels, and the sheets drawn from them. Anything
 * can be reworded where it stands; a sheet's own button draws it again. The
 * cards edit the same drafts as the side panel, so the two stay in step.
 */
export function Board({ comic, admin, copying, pageId, onClose, onChanged, onCopied, onPage, marks, onClearMarks }: BoardProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<CanvasHandle>(null);
  const moreNote = useRef<HTMLTextAreaElement>(null);

  const busy = comic.status === "generating";
  // The comic's words: read when the board opens, and again whenever a run starts or finishes.
  const { script, loaded } = useScript(comic.id, busy);
  const drafts = useDrafts();

  /** How big each card really is, as measured. */
  const [sizes, setSizes] = useState<Record<string, Size>>({});
  /** Cards put somewhere by hand; the rest stand where the layout puts them. */
  const [moved, setMoved] = useState<Record<string, Point>>({});
  const [selected, setSelected] = useState<string | null>(() => (pageId ? sheetId(pageId) : null));
  /** What is on its way to the server: a sheet's id, "pages" (being added), or "remove". One thing at a time. */
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [more, setMore] = useState({ count: 2, note: "" });
  /** The page being asked about before it is removed. */
  const [confirming, setConfirming] = useState<string | null>(null);
  /** Admin only: the model a sheet's next run is drawn with. */
  const [models, setModels] = useState<Record<string, string>>({});

  const graph = boardGraph(comic, script, drafts);
  const changed = changedNodes(comic, script, drafts);
  const waiting = changedSheets(comic, script, drafts);
  const live = new Set(liveWires(graph, changed));
  const at = { ...layoutBoard(graph, sizes), ...moved };
  const rects = rectsOf(graph, at, sizes);
  const settled = loaded && graph.nodes.every((node) => sizes[node.id]);
  // The whole board is usually too big to read at once: it opens on the row of the sheet the editor was on.
  const opened = comic.pages.find((p) => p.id === pageId) ?? comic.pages[0];
  const row = opened ? boundsOf(graph.nodes.filter((node) => node.pageId === opened.id && rects[node.id]).map((node) => rects[node.id])) : null;
  const focus = opened && row && rects[sheetId(opened.id)] ? [row, rects[sheetId(opened.id)]] : [];
  const cast = script?.characters.map((c) => c.name) ?? [];
  const storyPages = comic.pages.filter((p) => p.kind === "page").length;

  const onSize = useCallback((id: string, size: Size) => {
    setSizes((now) => (now[id]?.w === size.w && now[id]?.h === size.h ? now : { ...now, [id]: size }));
  }, []);
  const onMove = useCallback((id: string, point: Point) => setMoved((now) => ({ ...now, [id]: point })), []);

  // Keys go to the board from the moment it opens; when it closes, focus goes back to where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  // A key pressed while focus is nowhere (the button that had it is gone) is still the board's:
  // it must not turn pages or close the editor on the stage behind.
  useEffect(() => {
    const stray = (event: globalThis.KeyboardEvent) => {
      const el = root.current;
      if (!el || el.contains(event.target as Node)) return;
      event.stopPropagation();
      if (event.key === "Escape") onClose();
      else el.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", stray, true);
    return () => window.removeEventListener("keydown", stray, true);
  }, [onClose]);

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    // Nothing typed here should turn pages on the stage behind.
    event.stopPropagation();
    const target = event.target as HTMLElement;
    const typing = target.matches(FIELDS);
    if (event.key === "Escape") {
      // Out of the box first; once nothing is being typed, it closes the board.
      if (typing) root.current?.focus({ preventScroll: true });
      else onClose();
      return;
    }
    if (event.key === "Tab") {
      // Tab stays on the board: past the last control it comes round to the first.
      const stops = [...(root.current?.querySelectorAll<HTMLElement>(TABBABLE) ?? [])];
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (stops.length && (target === edge || target === root.current)) {
        event.preventDefault();
        (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
      }
      return;
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    const pan = 96;
    if (event.key === "+" || event.key === "=") canvas.current?.zoomBy(1.25);
    else if (event.key === "-" || event.key === "_") canvas.current?.zoomBy(0.8);
    else if (event.key === "0") canvas.current?.fit();
    else if (event.key === "ArrowLeft") canvas.current?.panBy(pan, 0);
    else if (event.key === "ArrowRight") canvas.current?.panBy(-pan, 0);
    else if (event.key === "ArrowUp") canvas.current?.panBy(0, pan);
    else if (event.key === "ArrowDown") canvas.current?.panBy(0, -pan);
    else return;
    event.preventDefault();
  };

  /** A change went through. When it went into a copy, the other sheets' unsent changes go there too. */
  const landed = (fresh: Comic, copied: boolean, sent?: string) => {
    if (!copied) return onChanged(fresh);
    carryDrafts(comic, fresh, sent);
    onCopied(fresh);
  };

  const run = async (page: ComicPage) => {
    if (sending || busy) return;
    const draft = sheetDraft(drafts, comic.id, page.id);
    const name = sheetName(comic.pages, page);
    // A panel that does not say what is drawn would be dropped by the server without a word.
    const blank = page.kind === "page" ? blankPanel(draft.panels) : -1;
    if (blank >= 0) {
      setError(`Say what is drawn in panel ${blank + 1} of ${name.toLowerCase()} first.`);
      choose(panelId(page.id, blank));
      return;
    }
    const marked = page.id === pageId && marks?.length ? marks : undefined;
    // Marks point at what a note is about: without the note they say nothing (the page editor holds them back too).
    if (marked && !draft.note.trim()) {
      setError(`${name} has ${marked.length === 1 ? "a mark" : "marks"} drawn on it. Say what should change there first.`);
      choose(sheetId(page.id));
      return;
    }
    setSending(page.id);
    setError(null);
    try {
      const { comic: fresh, copied } = await sendDraft({
        comic,
        page,
        draft,
        written: writtenFor(script, comic.pages, page),
        copying,
        marks: marked,
        artist: admin ? models[page.id] : undefined,
      });
      if (marked) onClearMarks?.();
      // Photos chosen in the page editor are not sent from here: they stay waiting there.
      if (draft.photos.length) changeDraft(draftKey(fresh.id, page.id), { photos: draft.photos });
      landed(fresh, copied, page.id);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(null);
    }
  };

  const addPages = async () => {
    if (sending || busy) return;
    setSending("pages");
    setError(null);
    try {
      // On someone else's locked comic, a change goes into a copy made at that moment.
      const { id, copied } = await changeTarget(comic.id, copying);
      const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${id}/extend`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: more.note.trim(), pages: more.count, uploads: [], links: [] }),
      });
      setMore({ count: more.count, note: "" });
      setAddOpen(false);
      landed(fresh, copied);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(null);
    }
  };

  const removePage = async (page: ComicPage) => {
    if (sending || busy) return;
    setSending("remove");
    setError(null);
    try {
      const { id, copied } = await changeTarget(comic.id, copying);
      const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${id}/pages/${page.id}`, { method: "DELETE" });
      clearDraft(draftKey(comic.id, page.id));
      setConfirming(null);
      setSelected(null);
      landed(fresh, copied, page.id);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(null);
    }
  };

  /** Choose a card and make sure it is on screen. */
  const choose = (id: string) => {
    setSelected(id);
    if (rects[id]) canvas.current?.reveal(rects[id]);
  };

  /** The "+" of the toolbar: the story is where pages are added. Its card grows by the form, so room is made for that too. */
  const openAdd = () => {
    setSelected(STORY);
    const story = rects[STORY];
    if (story) canvas.current?.reveal(addOpen ? story : { ...story, h: story.h + ADD_FORM_H });
    if (addOpen) moreNote.current?.focus({ preventScroll: true });
    else setAddOpen(true);
  };

  /** The one "run" of the toolbar. The server draws one run at a time for a comic, so it sends the first changed sheet and says so. */
  const first = comic.pages.find((p) => p.id === waiting[0]);
  const runFirst = () => {
    if (!first) return;
    choose(sheetId(first.id));
    void run(first);
  };

  const wires: Wire[] = [];
  for (const wire of graph.wires) {
    const from = rects[wire.from];
    const to = rects[wire.to];
    if (!from || !to) continue;
    const tone = wire.from === selected || wire.to === selected ? "selected" : live.has(wire.id) ? "live" : "idle";
    wires.push({ id: wire.id, d: wirePath(ports(from).out, ports(to).in), tone });
  }

  const card = (node: BoardNode): ReactNode => {
    const frame = {
      id: node.id,
      at: at[node.id] ?? { x: 0, y: 0 },
      width: DEFAULT_SIZE[node.kind].w,
      inputs: node.inputs,
      outputs: node.outputs,
      selected: selected === node.id,
      changed: changed.has(node.id),
      measured: !!sizes[node.id],
      onSize,
      onSelect: setSelected,
    };
    if (node.kind === "story") {
      return (
        <NodeFrame key={node.id} {...frame} label="Story" icon={<IconStory size={14} />} title="Story" meta={`${storyPages} page${storyPages === 1 ? "" : "s"}`}>
          <StoryCard
            comic={comic}
            script={script}
            loaded={loaded}
            open={addOpen}
            more={more}
            noteRef={moreNote}
            busy={busy}
            adding={sending === "pages"}
            held={!!sending}
            copying={copying}
            onOpen={(open) => (open ? openAdd() : setAddOpen(false))}
            onMore={setMore}
            onAdd={() => void addPages()}
          />
        </NodeFrame>
      );
    }

    const page = comic.pages.find((p) => p.id === node.pageId);
    if (!page) return null;
    const key = draftKey(comic.id, page.id);
    const draft = sheetDraft(drafts, comic.id, page.id);
    const written = writtenFor(script, comic.pages, page);
    const name = sheetName(comic.pages, page);
    const panels = shownPanels(comic, script, drafts, page);

    if (node.kind === "brief") {
      const cover = draft.cover ?? written.cover;
      const back = draft.back ?? written.back;
      return (
        <NodeFrame key={node.id} {...frame} label={`${name}: brief`} icon={<IconBrief size={14} />} title={name} meta="Brief">
          {page.kind === "cover" && cover ? (
            <CoverBrief cover={cover} onChange={(next) => changeDraft(key, { cover: next })} />
          ) : page.kind === "back" && back !== undefined ? (
            <BackBrief back={back} onChange={(next) => changeDraft(key, { back: next })} />
          ) : page.kind === "page" && (script || page.caption) ? (
            <PageBrief
              name={name}
              summary={script?.pages[comic.pages.filter((p) => p.kind === "page").indexOf(page)]?.summary ?? page.caption ?? ""}
              canAdd={panels.length > 0 && panels.length < MAX_PANELS}
              busy={busy}
              confirming={confirming === page.id}
              held={!!sending}
              copying={copying}
              onAddPanel={() => {
                changeDraft(key, { panels: [...panels, { shot: "medium shot", action: "", dialogue: [] }] });
                setSelected(panelId(page.id, panels.length));
              }}
              onConfirm={(asking) => setConfirming(asking ? page.id : null)}
              onRemove={() => void removePage(page)}
            />
          ) : (
            <EmptyBrief loaded={loaded} />
          )}
        </NodeFrame>
      );
    }

    if (node.kind === "panel") {
      const panel = panels[node.index];
      if (!panel) return null;
      const setPanels = (next: ScriptPanel[]) => changeDraft(key, { panels: next });
      return (
        <NodeFrame key={node.id} {...frame} label={`${name}, panel ${node.index + 1}`} icon={<IconPanel size={14} />} title={`Panel ${node.index + 1}`} meta={panel.shot}>
          <PanelCard
            sheet={name}
            number={node.index + 1}
            panel={panel}
            cast={cast}
            canRemove={panels.length > 1}
            onChange={(patch) => setPanels(panels.map((p, i) => (i === node.index ? { ...p, ...patch } : p)))}
            onRemove={() => {
              setPanels(panels.filter((_, i) => i !== node.index));
              setSelected(briefId(page.id));
            }}
          />
        </NodeFrame>
      );
    }

    const artist = getArtist(page.artist ?? comic.artist).name;
    const sheetChanged = changed.has(node.id);
    return (
      <NodeFrame
        key={node.id}
        {...frame}
        label={`${name}: the drawn sheet`}
        icon={<IconSheet size={14} />}
        title={name}
        tag={page.rev ? `r${page.rev}` : undefined}
        live={sheetChanged}
        meta={
          admin ? (
            <select
              value={models[page.id] ?? ""}
              onChange={(event) => setModels({ ...models, [page.id]: event.target.value })}
              aria-label={`${name}: the model that draws its next run`}
              title="The model that draws its next run"
              className="max-w-full cursor-pointer truncate rounded bg-transparent py-0.5 font-mono text-[10px] text-white/60 hover:text-white"
            >
              <option value="">{artist}</option>
              {ARTISTS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          ) : (
            artist
          )
        }
      >
        <SheetCard
          page={page}
          name={name}
          note={draft.note}
          changed={sheetChanged}
          relaid={panelsMoved(page.kind, draft, written)}
          blank={page.kind === "page" ? blankPanel(draft.panels) : -1}
          photos={draft.photos.length}
          marks={page.id === pageId ? (marks?.length ?? 0) : 0}
          busy={busy}
          sending={sending === page.id}
          held={!!sending}
          copying={copying}
          onNote={(note) => changeDraft(key, { note })}
          onRun={() => void run(page)}
          onOpen={() => onPage(page.id)}
        />
      </NodeFrame>
    );
  };

  const runLabel = busy
    ? `${waiting.length} waiting`
    : sending
      ? copying
        ? "Making your copy"
        : "Sending"
      : waiting.length === 1
        ? copying
          ? "Apply 1 change to my copy"
          : "Run 1 change"
        : `Run 1 of ${waiting.length}${copying ? " in my copy" : ""}`;
  const runHint = busy
    ? "The comic is being drawn. Your changes can go in as soon as it finishes."
    : first
      ? waiting.length === 1
        ? `Send the change to ${sheetName(comic.pages, first).toLowerCase()}.`
        : `Send the first of ${waiting.length} changed sheets: ${sheetName(comic.pages, first).toLowerCase()}. A comic is drawn one run at a time, so the rest stay as drafts until it finishes.`
      : "";

  return (
    <div
      ref={root}
      data-solo="board"
      role="dialog"
      aria-modal="true"
      aria-label={`Board: ${comic.title}`}
      tabIndex={-1}
      onKeyDown={onKey}
      // The board is dark, so what the site calls ink (the colour of every focus ring) is white here.
      style={{ "--color-ink": "#ffffff", colorScheme: "dark" } as CSSProperties}
      className="fixed inset-0 z-40 overflow-clip bg-[#141414] text-white outline-none"
    >
      {/* First in the page so Tab reaches Close first; above the canvas all the same. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the board"
          title="Close the board"
          className="pointer-events-auto grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#1f1f1f] text-white/80 shadow-[0_10px_30px_-14px_rgb(0_0_0/0.8)] ring-1 ring-white/10 transition-colors hover:text-white"
        >
          <IconClose size={18} />
        </button>
        <div className={`${pill} max-w-[min(26rem,calc(100vw-4.5rem))] min-w-0`}>
          <span className="shrink-0 font-mono text-[10px] tracking-[0.14em] text-white/60 uppercase">Board</span>
          <h2 className="truncate font-display text-[16px] leading-none tracking-wide text-white uppercase">{comic.title}</h2>
        </div>
        {copying && (
          <p className={pill}>
            <span className="shrink-0">
              <IconLock size={14} />
            </span>
            Locked by its maker: your changes go into a copy of your own
          </p>
        )}
        {busy && (
          <p className={pill} role="status">
            <span className="pulse-dot h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden />
            {comic.progress || "The comic is being drawn."}
          </p>
        )}
      </header>

      {error && (
        <p role="alert" className="absolute top-[4.25rem] left-1/2 z-10 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1 rounded-2xl bg-accent py-1.5 pr-1.5 pl-3.5 text-[13px] leading-snug text-white shadow-[0_10px_30px_-10px_rgb(0_0_0/0.8)]">
          {error}
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="grid h-7 w-7 shrink-0 place-items-center rounded-full hover:bg-black/15">
            <IconClose size={12} />
          </button>
        </p>
      )}

      <Canvas
        ref={canvas}
        rects={rects}
        focus={focus}
        settled={settled}
        selected={selected}
        changed={changed}
        onSelect={setSelected}
        onMove={onMove}
        onAdd={openAdd}
        onTidy={() => setMoved({})}
        run={
          waiting.length > 0 && (
            <button
              type="button"
              onClick={runFirst}
              disabled={busy || !!sending}
              aria-label={`${runLabel}. ${runHint}`}
              title={runHint}
              className="flex h-[52px] items-center gap-2 rounded-full bg-accent px-5 font-mono text-[11px] tracking-[0.14em] text-white uppercase shadow-[0_12px_36px_-12px_rgb(0_0_0/0.85)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              <IconRedraw size={16} />
              {runLabel}
            </button>
          )
        }
      >
        <Wires wires={wires} />
        <datalist id="board-cast">
          {cast.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {graph.nodes.map(card)}
      </Canvas>

    </div>
  );
}
