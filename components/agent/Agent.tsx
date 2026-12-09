"use client";

// The studio's one chat: make comics, change pages, try styles, look around,
// all by asking. Every answer ends with three next steps to tap. Anything that
// draws (new comics, a new style for a whole comic) waits on a Make press that
// says it uses image credits; a page change while editing goes straight away.

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { defaultSuggestions, needsGo, type AgentAction, type AgentContext, type AgentPlan, type GoTo } from "@/lib/agent";
import { useAttachments } from "@/lib/attachments";
import { api, pageUrl } from "@/lib/client";
import { changeTarget } from "@/lib/editing";
import { getEra } from "@/lib/eras";
import { markMade, rememberKey } from "@/lib/local";
import { useLibrary } from "@/lib/store";
import { allStyles, findAnyStyle, makeStyle, useMadeStyles } from "@/lib/use-styles";
import type { Comic, ComicPage, StudioInfo } from "@/lib/types";
import type { Mark } from "@/lib/marks";
import { IconClose, IconNext, IconPhoto, IconPlus, IconPrev, IconSend } from "../icons";
import { StylePicker } from "../StylePicker";

export interface AgentHandle {
  /** Open it, with the caret in the box, and optionally say something first. */
  focus(ask?: string): void;
}

type Status = "waiting" | "going" | "done" | "failed" | "skipped";
interface Step {
  action: AgentAction;
  status: Status;
  error?: string;
  made?: string[];
}
interface Message {
  id: number;
  role: "user" | "assistant";
  text: string;
  steps?: Step[];
  suggestions?: string[];
  files?: string[];
}

interface Props {
  ref?: Ref<AgentHandle>;
  info: StudioInfo;
  open: boolean;
  docked: boolean;
  /** Measured on a phone, so the page can sit above it. */
  panelRef?: (node: HTMLElement | null) => void;
  name?: string;
  where: AgentContext["where"];
  comic?: Comic;
  page?: ComicPage;
  pageLabel?: string;
  editable: boolean;
  copying: boolean;
  marks: Mark[];
  people: string[];
  comics: Comic[];
  canPrev: boolean;
  canNext: boolean;
  onPrev(): void;
  onNext(): void;
  onOpen(): void;
  onClose(): void;
  onStopEditing(): void;
  onStarted(first: Comic, also: Comic[]): void;
  onChanged(fresh: Comic): void;
  onCopied(fresh: Comic): void;
  onClearMarks(): void;
  onGo(to: GoTo, comic?: string): void;
}

/** Big first taps for an empty chat: no typing needed. */
const STARTERS: { mark: string; label: string; ask?: string }[] = [
  { mark: "✦", label: "Surprise me", ask: "Surprise me with a fun comic" },
  { mark: "▦", label: "3 comics, 3 styles", ask: "Make 3 different comics, one in Prestige, one in Golden Age, one in Noir, each with its own story" },
  { mark: "◐", label: "Make my own style", ask: "Help me make my own style" },
  { mark: "↑", label: "From a photo, video or script" },
];

let ids = 0;
const nextId = () => (ids += 1);

const WORDS: Record<AgentAction["type"], string> = {
  make: "New comic",
  edit: "Change this page",
  retake: "Draw this page again",
  restyle: "Same story, new style",
  restory: "New story",
  more: "Add pages",
  style: "New style",
  go: "",
};

/** One comic being drawn: its cover as soon as there is one, and a way to open it. */
function MadeCard({ id, onOpen }: { id: string; onOpen(): void }) {
  const { comics } = useLibrary();
  const comic = comics?.find((c) => c.id === id);
  if (!comic) return null;
  const cover = comic.pages.find((p) => p.kind === "cover");
  const thumb = cover?.status === "ready" ? pageUrl(cover, 320) : undefined;
  const done = comic.pages.filter((p) => p.status === "ready").length;
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-2 text-left hover:border-ink/40">
      <span className="grid h-16 w-11 shrink-0 place-items-center overflow-hidden rounded-[3px] bg-stage ring-1 ring-line">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element -- a stored thumbnail
          <img src={thumb} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium">{comic.title}</span>
        <span className="block text-[13px] text-mute">
          {comic.status === "generating" ? `Drawing · ${done} of ${comic.pages.length} pages` : comic.status === "ready" ? "Ready to read" : "Something went wrong"}
        </span>
      </span>
      <span className="shrink-0 rounded-full bg-ink px-3 py-1.5 text-[13px] font-medium text-paper">Open</span>
    </button>
  );
}

/** A comic it wants to make, which they can tweak before pressing Make. */
function MakeCard({ step, onChange, by }: { step: Step & { action: Extract<AgentAction, { type: "make" }> }; onChange(next: AgentAction): void; by?: string }) {
  const a = step.action;
  const [styling, setStyling] = useState(false);
  const style = a.style === "new" ? undefined : (findAnyStyle(a.style) ?? getEra(a.style));
  const locked = step.status !== "waiting";
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-white p-3">
      <input
        value={a.title ?? ""}
        disabled={locked}
        onChange={(e) => onChange({ ...a, title: e.target.value })}
        placeholder="Title (or let it pick)"
        aria-label="Title"
        className="w-full bg-transparent font-display text-[20px] leading-tight uppercase tracking-wide outline-none placeholder:text-ink/25"
      />
      <textarea
        value={a.idea}
        disabled={locked}
        onChange={(e) => onChange({ ...a, idea: e.target.value })}
        rows={3}
        aria-label="The story"
        className="w-full resize-none rounded-xl bg-stage px-3 py-2 text-[15px] leading-snug outline-none focus:ring-1 focus:ring-ink/30"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={locked}
          onClick={() => setStyling((s) => !s)}
          className="flex h-10 items-center gap-2 rounded-full border border-line px-3 text-[14px] hover:border-ink/40"
        >
          {style && (
            <span className="flex -space-x-1" aria-hidden>
              {style.swatch.map((c) => (
                <span key={c} className="h-3.5 w-3.5 rounded-full border border-white" style={{ background: c }} />
              ))}
            </span>
          )}
          {style?.name ?? "Your new style"}
          <span className="text-mute">· change</span>
        </button>
        <span className="flex h-10 items-center rounded-full border border-line">
          <button type="button" disabled={locked || a.pages <= 1} onClick={() => onChange({ ...a, pages: a.pages - 1 })} aria-label="Fewer pages" className="h-10 w-10 text-[18px] disabled:opacity-30">
            −
          </button>
          <span className="min-w-[4.5rem] text-center text-[14px]">{a.pages} pages</span>
          <button type="button" disabled={locked || a.pages >= 12} onClick={() => onChange({ ...a, pages: a.pages + 1 })} aria-label="More pages" className="h-10 w-10 text-[18px] disabled:opacity-30">
            +
          </button>
        </span>
      </div>
      {styling && !locked && (
        <StylePicker
          compact
          by={by}
          value={a.style}
          onChange={(id) => {
            onChange({ ...a, style: id });
            setStyling(false);
          }}
        />
      )}
    </div>
  );
}

function StepLine({ step }: { step: Step }) {
  const a = step.action;
  const style = "style" in a && a.style ? (findAnyStyle(a.style) ?? getEra(a.style)) : undefined;
  const detail =
    a.type === "restyle"
      ? `In ${style?.name ?? "a new style"}, as a copy. The original stays as it is.`
      : a.type === "restory"
        ? `From the same material${style ? `, in ${style.name}` : ""}. The original stays as it is.`
        : a.type === "more"
          ? `${a.pages} more page${a.pages === 1 ? "" : "s"}${a.note ? `: ${a.note}` : ""}`
          : a.type === "edit"
            ? a.note
            : a.type === "style"
              ? `${a.name}: ${a.look}`
              : "";
  return (
    <div className="rounded-2xl border border-line bg-white px-3 py-2.5">
      <p className="text-[14px] font-medium">{WORDS[a.type]}</p>
      {detail && <p className="mt-0.5 text-[13.5px] leading-snug text-mute">{detail}</p>}
    </div>
  );
}

export function Agent({ ref, panelRef, ...props }: Props) {
  const { info, open, docked, comic, page, where } = props;
  const made = useMadeStyles();
  const files = useAttachments(info.storage);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  const busy = comic?.status === "generating";
  const context = useMemo<AgentContext>(
    () => ({
      name: props.name,
      where,
      comic: comic
        ? {
            id: comic.id,
            title: comic.title,
            style: comic.era,
            page: props.pageLabel,
            pageKind: page?.kind,
            pages: comic.pages.filter((p) => p.kind === "page").length,
            busy: !!busy,
            editable: props.editable,
          }
        : undefined,
      circles: props.marks.length,
      files: files.list.map((f) => f.file.name),
      styles: allStyles(),
      comics: props.comics.slice(0, 60).map((c) => ({ id: c.id, title: c.title })),
      people: props.people,
    }),
    // `made` is read through allStyles(): a new style changes the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.name, where, comic, page?.kind, props.pageLabel, busy, props.editable, props.marks.length, files.list, props.people, props.comics, made],
  );

  const greeting = useMemo(() => {
    const hi = props.name ? `Hi ${props.name}!` : "Hi!";
    if (where === "editing") return `What should change on ${props.pageLabel ? `the ${props.pageLabel.toLowerCase()}` : "this page"}? Tell me in your own words.`;
    if (where === "reading" && comic) return `${hi} Ask me anything about "${comic.title}", or tell me what to make next.`;
    return `${hi} Tell me what to make, or tap an idea below. A few words is enough.`;
  }, [props.name, where, comic, props.pageLabel]);

  // Keep the newest message in view.
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages, thinking]);

  const patchStep = useCallback((messageId: number, index: number, change: Partial<Step>) => {
    setMessages((all) => all.map((m) => (m.id === messageId && m.steps ? { ...m, steps: m.steps.map((s, i) => (i === index ? { ...s, ...change } : s)) } : m)));
  }, []);

  /** Comics started here, so the studio can show them without asking the server again. */
  const startedHere = useRef(new Map<string, Comic>());
  const remember = (comic: Comic, maker?: string) => {
    markMade(comic.id);
    if (maker) rememberKey(comic.id, maker);
    startedHere.current.set(comic.id, comic);
  };

  /** Carry one step out. Returns ids of comics it started. */
  const run = useCallback(async (action: AgentAction): Promise<string[]> => {
    const p = latest.current;
    const target = p.comic;
    const uploads = files.list.filter((f) => f.upload).map((f) => f.upload!);
    switch (action.type) {
      case "go":
        p.onGo(action.to, action.comic);
        return [];
      case "style":
        return [(await makeStyle(action.look, action.name, p.name)).id];
      case "make": {
        const made = await api<{ comic: Comic; maker?: string }>("/api/generate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: action.idea, title: action.title?.trim() || undefined, era: action.style, pages: action.pages, uploads, links: [] }),
        });
        remember(made.comic, made.maker);
        return [made.comic.id];
      }
      case "restyle":
      case "restory": {
        if (!target) throw new Error("Open a comic first.");
        const made = await api<{ comic: Comic; maker?: string }>(`/api/comics/${target.id}/${action.type === "restyle" ? "restyle" : "again"}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ style: action.style }),
        });
        remember(made.comic, made.maker);
        return [made.comic.id];
      }
      case "more": {
        if (!target) throw new Error("Open a comic first.");
        const { id, copied } = await changeTarget(target.id, p.copying);
        const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${id}/extend`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: action.note, pages: action.pages, uploads, links: [] }),
        });
        if (copied) p.onCopied(fresh);
        else p.onChanged(fresh);
        return [];
      }
      case "edit":
      case "retake": {
        if (!target || !p.page) throw new Error("Open a page first.");
        const { id, copied } = await changeTarget(target.id, p.copying);
        const body = action.type === "edit" ? { prompt: action.note, marks: p.marks } : {};
        const { comic: fresh } = await api<{ comic: Comic }>(`/api/comics/${id}/pages/${p.page.id}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        p.onClearMarks();
        if (copied) p.onCopied(fresh);
        else p.onChanged(fresh);
        return [];
      }
    }
  }, [files.list]);

  /** Steps that need no press go now; a new style comes first so comics can wear it. */
  const runNow = useCallback(
    async (messageId: number, steps: Step[]) => {
      let styleId: string | null = null;
      for (const [i, step] of steps.entries()) {
        if (step.action.type !== "style") continue;
        patchStep(messageId, i, { status: "going" });
        try {
          [styleId] = await run(step.action);
          patchStep(messageId, i, { status: "done" });
        } catch (error) {
          patchStep(messageId, i, { status: "failed", error: (error as Error).message });
        }
      }
      setMessages((all) =>
        all.map((m) =>
          m.id === messageId && m.steps
            ? { ...m, steps: m.steps.map((s) => (s.action.type === "make" && s.action.style === "new" ? { ...s, action: { ...s.action, style: styleId ?? "prestige" } } : s)) }
            : m,
        ),
      );
      for (const [i, step] of steps.entries()) {
        if (step.action.type === "style" || needsGo(step.action)) continue;
        patchStep(messageId, i, { status: "going" });
        try {
          await run(step.action);
          patchStep(messageId, i, { status: "done" });
        } catch (error) {
          patchStep(messageId, i, { status: "failed", error: (error as Error).message });
        }
      }
    },
    [patchStep, run],
  );

  /** The Make press: every waiting step of one answer, side by side. */
  const go = async (message: Message) => {
    const waiting = (message.steps ?? []).map((s, i) => [s, i] as const).filter(([s]) => s.status === "waiting" && needsGo(s.action));
    for (const [, i] of waiting) patchStep(message.id, i, { status: "going" });
    const results = await Promise.allSettled(waiting.map(([s]) => run(s.action)));
    const started: string[] = [];
    results.forEach((r, k) => {
      const i = waiting[k][1];
      if (r.status === "fulfilled") {
        started.push(...r.value);
        patchStep(message.id, i, { status: "done", made: r.value });
      } else patchStep(message.id, i, { status: "failed", error: (r.reason as Error)?.message ?? "It could not be started." });
    });
    if (started.length) files.clear();
    const p = latest.current;
    // The studio puts them on the shelf and opens the first.
    const real = started.map((id) => startedHere.current.get(id)).filter((c): c is Comic => !!c);
    if (real.length) p.onStarted(real[0], real.slice(1));
  };

  const send = async (said: string) => {
    const words = said.trim();
    if ((!words && !files.list.length) || thinking) return;
    if (files.uploading) return;
    const mine: Message = { id: nextId(), role: "user", text: words || "Make a comic from this", files: files.list.map((f) => f.file.name) };
    const history = [...messages, mine];
    setMessages(history);
    setText("");
    setThinking(true);
    let plan: AgentPlan;
    try {
      plan = await api<AgentPlan>("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns: history.map((m) => ({ role: m.role, text: m.text })), context }),
      });
    } catch {
      plan = { reply: "I couldn't reach the studio just now. Try that again in a moment.", actions: [], suggestions: defaultSuggestions(context) };
    }
    setThinking(false);
    const steps: Step[] = plan.actions.map((action) => ({ action, status: "waiting" }));
    const reply: Message = { id: nextId(), role: "assistant", text: plan.reply, steps, suggestions: plan.suggestions };
    setMessages((all) => [...all, reply]);
    if (steps.length) void runNow(reply.id, steps);
  };

  useImperativeHandle(ref, () => ({
    focus(ask) {
      latest.current.onOpen();
      window.setTimeout(() => box.current?.focus({ preventScroll: true }), 60);
      if (ask) void send(ask);
    },
  }));

  const last = messages[messages.length - 1];
  const chips = last?.role === "assistant" && last.suggestions?.length ? last.suggestions : defaultSuggestions(context);
  const editing = where === "editing";

  if (!open) {
    if (!docked) return null;
    return (
      <button
        type="button"
        onClick={props.onOpen}
        data-solo="chat"
        className="glass-cta fixed right-5 bottom-5 z-40 flex h-14 items-center gap-2 rounded-full px-5 text-[16px] font-medium shadow-lg transition-transform hover:scale-[1.03] active:scale-95"
      >
        <span className="text-[18px]" aria-hidden>
          ✦
        </span>
        Ask the studio
      </button>
    );
  }

  return (
    <aside
      ref={panelRef}
      data-solo="chat"
      aria-label="Studio chat"
      onKeyDown={(event) => event.stopPropagation()}
      className={
        docked
          ? "fixed top-0 right-0 bottom-0 z-40 flex w-[400px] flex-col border-l border-line bg-paper"
          : "fixed inset-x-0 bottom-0 z-40 flex max-h-[min(70dvh,640px)] flex-col rounded-t-[28px] glass-panel pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_40px_-20px_rgb(0_0_0/0.35)]"
      }
    >
      <header className={`flex shrink-0 items-center gap-2 px-4 ${docked ? "pt-[max(1rem,env(safe-area-inset-top))] pb-3" : "pt-3 pb-2"}`}>
        {!docked && <span aria-hidden className="absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-ink/15" />}
        {editing ? (
          <>
            <button type="button" onClick={props.onPrev} disabled={!props.canPrev} aria-label="Previous page" className="grid h-11 w-11 place-items-center rounded-full hover:bg-ink/5 disabled:opacity-25">
              <IconPrev size={18} />
            </button>
            <p className="min-w-0 flex-1 truncate text-center text-[15px] font-medium">Changing {props.pageLabel?.toLowerCase()}</p>
            <button type="button" onClick={props.onNext} disabled={!props.canNext} aria-label="Next page" className="grid h-11 w-11 place-items-center rounded-full hover:bg-ink/5 disabled:opacity-25">
              <IconNext size={18} />
            </button>
            <button type="button" onClick={props.onStopEditing} className="h-10 rounded-full bg-ink px-4 text-[14px] font-medium text-paper">
              Done
            </button>
          </>
        ) : (
          <>
            <p className="flex-1 font-display text-[22px] leading-none uppercase tracking-wide">
              <span className="mr-1.5 text-accent" aria-hidden>
                ✦
              </span>
              Ask the studio
            </p>
            <button type="button" onClick={props.onClose} aria-label="Hide the chat" title="Hide the chat" className="grid h-11 w-11 place-items-center rounded-full text-mute hover:bg-ink/5 hover:text-ink">
              <IconClose size={18} />
            </button>
          </>
        )}
      </header>

      <div ref={scroller} className={`min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-3 ${docked ? "" : "max-h-[44dvh]"}`}>
        {editing && (
          <div className="flex items-center gap-2 rounded-2xl bg-accent/8 px-3 py-2.5 text-[14px] leading-snug">
            <span className="text-[20px]" aria-hidden>
              ◯
            </span>
            <span className="flex-1">
              {props.marks.length
                ? `${props.marks.length} circle${props.marks.length > 1 ? "s" : ""} on the page. Now say what should change there.`
                : "Draw a circle on the page around anything you want changed."}
            </span>
            {props.marks.length > 0 && (
              <button type="button" onClick={props.onClearMarks} className="shrink-0 text-[13px] text-mute underline">
                Clear
              </button>
            )}
          </div>
        )}
        <p className="max-w-[92%] rounded-2xl rounded-tl-md bg-stage px-3.5 py-2.5 text-[15.5px] leading-snug">{greeting}</p>
        {!editing && messages.length === 0 && (
          <div className="grid grid-cols-2 gap-2">
            {STARTERS.map((s) => (
              <button
                key={s.label}
                type="button"
                disabled={thinking}
                onClick={() => (s.ask ? void send(s.ask) : picker.current?.click())}
                className="flex min-h-[76px] flex-col items-start justify-between gap-1.5 rounded-2xl border border-line bg-white p-3 text-left transition-colors hover:border-ink/50 disabled:opacity-50"
              >
                <span className="text-[18px] leading-none text-accent" aria-hidden>
                  {s.mark}
                </span>
                <span className="text-[15px] leading-tight font-medium">{s.label}</span>
              </button>
            ))}
          </div>
        )}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-tr-md bg-ink px-3.5 py-2.5 text-[15.5px] leading-snug text-paper">
              {m.text}
              {m.files && m.files.length > 0 && <p className="mt-1 text-[12.5px] opacity-70">With {m.files.join(", ")}</p>}
            </div>
          ) : (
            <div key={m.id} className="space-y-2">
              <p className="max-w-[92%] rounded-2xl rounded-tl-md bg-stage px-3.5 py-2.5 text-[15.5px] leading-snug">{m.text}</p>
              {m.steps
                ?.map((s, i) => [s, i] as const)
                .filter(([s]) => s.action.type !== "go")
                .map(([s, i]) => (
                  <div key={i} className="space-y-1.5">
                    {s.action.type === "make" ? (
                      <MakeCard
                        by={props.name}
                        step={s as Step & { action: Extract<AgentAction, { type: "make" }> }}
                        onChange={(next) => setMessages((all) => all.map((x) => (x.id === m.id && x.steps ? { ...x, steps: x.steps.map((y, j) => (j === i ? { ...y, action: next } : y)) } : x)))}
                      />
                    ) : (
                      <StepLine step={s} />
                    )}
                    {s.status === "going" && <p className="px-1 text-[13px] text-mute">Working on it…</p>}
                    {s.status === "failed" && <p className="px-1 text-[13px] text-accent">{s.error}</p>}
                    {s.status === "done" && !needsGo(s.action) && <p className="px-1 text-[13px] text-mute">Done.</p>}
                    {s.made?.map((id) => (
                      <MadeCard key={id} id={id} onOpen={() => props.onGo("comic", id)} />
                    ))}
                  </div>
                ))}
              {(m.steps ?? []).some((s) => s.status === "waiting" && needsGo(s.action)) && (
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => void go(m)}
                    disabled={(m.steps ?? []).some((s) => s.status === "going")}
                    className="glass-cta h-12 flex-1 rounded-full text-[16px] font-medium disabled:opacity-50"
                  >
                    {(() => {
                      const waiting = (m.steps ?? []).filter((s) => s.status === "waiting" && needsGo(s.action));
                      const makes = waiting.filter((s) => s.action.type === "make").length;
                      return makes > 1 ? `Make all ${makes}` : waiting[0]?.action.type === "more" ? "Add the pages" : waiting[0]?.action.type === "make" ? "Make it" : "Start";
                    })()}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setMessages((all) => all.map((x) => (x.id === m.id && x.steps ? { ...x, steps: x.steps.map((y) => (y.status === "waiting" ? { ...y, status: "skipped" as const } : y)) } : x)))
                    }
                    className="h-12 px-3 text-[14px] text-mute hover:text-ink"
                  >
                    Not now
                  </button>
                </div>
              )}
              {(m.steps ?? []).some((s) => s.status === "waiting" && needsGo(s.action)) && <p className="px-1 text-[12.5px] text-mute">Drawing uses image credits.</p>}
            </div>
          ),
        )}
        {thinking && (
          <p className="flex w-max gap-1 rounded-2xl rounded-tl-md bg-stage px-4 py-3.5" aria-label="Thinking">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-ink/40" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </p>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t border-line/70 px-3 pt-2.5 pb-3">
        {(editing || messages.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={thinking}
              onClick={() => void send(chip)}
              className="min-h-10 max-w-full rounded-full border border-line bg-white px-3.5 py-1.5 text-[14px] leading-tight hover:border-ink/50 disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
          </div>
        )}
        {files.list.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {files.list.map((f) => (
              <li key={f.key} className="flex h-8 items-center gap-1.5 rounded-full bg-stage pr-1 pl-3 text-[13px]">
                <span className="max-w-[10rem] truncate">{f.file.name}</span>
                {!f.upload && !f.error && <span className="text-mute">{Math.round(f.progress * 100)}%</span>}
                {f.error && <span className="text-accent">failed</span>}
                <button type="button" onClick={() => files.remove(f.key)} aria-label={`Remove ${f.file.name}`} className="grid h-6 w-6 place-items-center rounded-full hover:bg-ink/10">
                  <IconClose size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send(text);
          }}
        >
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              files.add([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            aria-label="Add a photo, video, screenplay or any file"
            title="Add a photo, video, screenplay or any file"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line bg-white text-mute hover:text-ink"
          >
            <IconPhoto size={20} />
          </button>
          <textarea
            ref={box}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(text);
              }
              if (event.key === "Escape" && editing) props.onStopEditing();
            }}
            rows={1}
            placeholder={editing ? "What should change?" : "Ask for anything…"}
            aria-label="Message"
            className="max-h-36 min-h-12 flex-1 resize-none rounded-3xl border border-line bg-white px-4 py-3 text-[16px] leading-snug outline-none focus:border-ink"
          />
          <button
            type="submit"
            disabled={thinking || files.uploading || (!text.trim() && !files.list.length)}
            aria-label="Send"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink text-paper disabled:opacity-30"
          >
            <IconSend size={18} />
          </button>
        </form>
        <div className="flex justify-center gap-4 text-[13px] text-mute">
          {editing ? (
            <button type="button" onClick={() => props.onGo("details")} className="h-8 hover:text-ink">
              More tools: words, panels, layers
            </button>
          ) : (
            <button type="button" onClick={() => props.onGo("maker")} className="flex h-8 items-center gap-1 hover:text-ink">
              <IconPlus size={14} /> Detailed maker
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
