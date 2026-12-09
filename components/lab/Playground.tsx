"use client";

// The image playground: one screen, made for a phone. The picture fills the
// middle; the dock at the bottom holds the model, the tool and the words.
// Every result can be worked on again, so edits stack up the way Nano Banana
// 3 is meant to be used: change one thing, keep everything else.

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadImage, runApi, shrinkImage, triesApi, videoInput } from "@/lib/lab/client";
import { ASPECTS, estimate, FONTS, LAB_MODELS, LAB_TOOLS, labModel, labTool, money, SCENES, type LabAspect, type LabModel, type LabTool } from "@/lib/lab/models";
import type { RunInput, RunOutput } from "@/lib/lab/run";
import { useSession } from "@/lib/session";
import { AliveViewer } from "./AliveViewer";
import type { GlassMaps } from "./GlassViewer";
import { MarkCanvas, type MarkHandle } from "./MarkCanvas";
import { Paint3D } from "./Paint3D";
import { Techniques, type TryIt } from "./Techniques";

const MeshViewer = dynamic(() => import("./MeshViewer").then((m) => m.MeshViewer), { ssr: false });
const GlassViewer = dynamic(() => import("./GlassViewer").then((m) => m.GlassViewer), { ssr: false });

type Pick = LabModel | "both";

interface Picture {
  url: string;
  w: number;
  h: number;
  mime: string;
  kind: RunOutput["kind"] | "upload";
  label?: string;
  model?: LabModel;
  /** Nano Banana 3's turn, to keep editing it. */
  turn?: string;
}

interface Run {
  model: LabModel;
  outputs: RunOutput[];
  usd: number;
  ms: number;
  turn?: string;
  note?: string;
  error?: string;
}

const noBar = "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const chip = "h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition active:scale-95";
const on = "bg-ink text-white";
const off = "bg-white text-ink ring-1 ring-line";
const checker = "bg-[conic-gradient(#e9e9e5_25%,#fff_0_50%,#e9e9e5_0_75%,#fff_0)] bg-[length:18px_18px]";

const HISTORY_KEY = "lab.history.v1";

function useFit(w: number, h: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (!w || !h || !cw || !ch) return setBox({ width: 0, height: 0 });
      const k = Math.min(cw / w, ch / h);
      setBox({ width: Math.floor(w * k), height: Math.floor(h * k) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w, h]);
  return { ref, box };
}

async function sizeOf(url: string): Promise<{ w: number; h: number }> {
  try {
    const img = await loadImage(url);
    return { w: img.naturalWidth || 1024, h: img.naturalHeight || 1024 };
  } catch {
    return { w: 1024, h: 1024 };
  }
}

const downloadHref = (url: string) => (url.startsWith("/api/lab/file/") ? `${url}?download=playground` : url);

export function Playground() {
  useSession(); // the admin's sign-in, so their runs are never limited
  const [pick, setPick] = useState<Pick>("nano");
  const [tool, setTool] = useState<LabTool>("create");
  const [prompt, setPrompt] = useState("");
  const [slot, setSlot] = useState("");
  const [aspect, setAspect] = useState<LabAspect>("3:4");
  const [scene, setScene] = useState<string>("golden");
  const [palette, setPalette] = useState<string[]>([]);
  const [font, setFont] = useState("");
  const [hd, setHd] = useState(false);
  const [search, setSearch] = useState(false);
  const [brush, setBrush] = useState(28);
  const [painted, setPainted] = useState(false);
  const [refs, setRefs] = useState<string[]>([]);
  const [video, setVideo] = useState<{ video?: string; frames?: string[]; poster: string } | null>(null);
  const [current, setCurrent] = useState<Picture | null>(null);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [layers, setLayers] = useState<{ outs: RunOutput[]; hidden: Set<number> } | null>(null);
  const [alive, setAlive] = useState<{ color: string; depth: string; normal: string } | null>(null);
  const [solid, setSolid] = useState(true);
  const [glass, setGlass] = useState<GlassMaps | null>(null);
  const [history, setHistory] = useState<Picture[]>([]);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [spent, setSpent] = useState(0);
  const [left, setLeft] = useState<number | null>(null);
  const [sheet, setSheet] = useState<null | "ideas" | "style">(null);
  const [studio3d, setStudio3d] = useState(false);
  const mark = useRef<MarkHandle>(null);
  const toolRowRef = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const refFile = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const info = labTool(tool);
  const models: LabModel[] = pick === "both" ? (["nano", "sunburst"] as LabModel[]).filter((m) => info.models.includes(m)) : [pick];
  const cost = models.reduce((sum, m) => sum + estimate(m, tool) * (hd ? 1.6 : 1), 0);
  const brushOn = tool === "mark" || tool === "cutout";
  const { ref: stage, box } = useFit(current?.w ?? 0, current?.h ?? 0);

  // Start from a shared link (a technique's Try, a breakdown page) and remember past results.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]") as Picture[];
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(saved)) setHistory(saved.filter((p) => p.url?.startsWith("/api/lab/file/")).slice(0, 30));
    } catch {}
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tool");
    if (t && LAB_TOOLS.some((x) => x.key === t)) setTool(t as LabTool);
    const m = q.get("model");
    if (m === "both" || LAB_MODELS.some((x) => x.key === m)) setPick(m as Pick);
    const p = q.get("p");
    if (p) setPrompt(p);
    const ar = q.get("ar");
    if (ar && (ASPECTS as readonly string[]).includes(ar)) setAspect(ar as LabAspect);
    const sc = q.get("scene");
    if (sc) setScene(sc);
    const src = q.get("src");
    if (src?.startsWith("/api/lab/file/")) void sizeOf(src).then((s) => setCurrent({ url: src, ...s, mime: "image/png", kind: "image" }));
    if (t === "paint3d") setStudio3d(true);
    triesApi().then((r) => setLeft(r.left)).catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 30)));
    } catch {}
  }, [history]);

  useEffect(() => {
    if (!busy) return;
    const start = performance.now();
    const id = setInterval(() => setElapsed(Math.round((performance.now() - start) / 1000)), 500);
    return () => {
      clearInterval(id);
      setElapsed(0);
    };
  }, [busy]);

  // A tool the chosen model can't do moves to one that can.
  const chooseTool = (t: LabTool) => {
    const ti = labTool(t);
    if (t === "paint3d") return setStudio3d(true);
    setTool(t);
    setError(null);
    if (pick !== "both" && !ti.models.includes(pick)) setPick(ti.models[0]);
    if (pick === "both" && ti.models.filter((m) => m === "nano" || m === "sunburst").length < 2) setPick(ti.models[0]);
    if (t !== "create" && t !== "vector" && t !== "animate" && t !== "video" && current && layers) setLayers(null);
  };

  const onUpload = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      if (f.type.startsWith("video/")) {
        const v = await videoInput(f);
        setVideo(v);
        setTool("video");
        setPick("nano");
        return;
      }
      const url = await shrinkImage(f);
      const s = await sizeOf(url);
      setCurrent({ url, ...s, mime: url.startsWith("data:image/png") ? "image/png" : "image/jpeg", kind: "upload" });
      setRuns(null);
      setLayers(null);
      setAlive(null);
      setGlass(null);
      if (!labTool(tool).needsImage && tool !== "glass") chooseTool("edit");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open that file.");
    }
  };

  const onRef = async (f: File | undefined) => {
    if (!f) return;
    try {
      const url = await shrinkImage(f, 1024);
      setRefs((r) => [...r, url].slice(0, 6));
    } catch {
      setError("Couldn't open that picture.");
    }
  };

  const show = useCallback(async (run: Run) => {
    const outs = run.outputs;
    const g = outs.find((o) => o.kind === "glass");
    const gn = outs.find((o) => o.kind === "normal");
    setGlass(
      g && gn
        ? { glass: g.url, normal: gn.url, depth: outs.find((o) => o.kind === "depth")?.url, caustic: outs.find((o) => o.kind === "caustic")?.url, backdrop: outs.find((o) => o.kind === "backdrop")?.url }
        : null,
    );
    const depth = g ? undefined : outs.find((o) => o.kind === "depth");
    const normal = outs.find((o) => o.kind === "normal");
    const pictureOut = outs.find((o) => o.kind === "image" || o.kind === "svg" || o.kind === "gif");
    if (depth && normal && pictureOut) {
      setAlive({ color: pictureOut.url, depth: depth.url, normal: normal.url });
      setLayers(null);
    } else if (outs.some((o) => o.kind === "layer")) {
      setLayers({ outs: outs.filter((o) => o.kind === "layer"), hidden: new Set() });
      setAlive(null);
    } else {
      setLayers(null);
      setAlive(null);
    }
    const first = outs.find((o) => o.kind === "image" || o.kind === "gif" || o.kind === "glass") ?? outs.find((o) => o.kind === "svg") ?? outs[0];
    if (first) {
      const s = await sizeOf(first.url);
      const pic: Picture = { url: first.url, ...s, mime: first.mime, kind: first.kind, label: first.label, model: run.model, turn: run.turn };
      setCurrent(pic);
      setHistory((h) => [pic, ...h.filter((x) => x.url !== pic.url)].slice(0, 30));
    }
  }, []);

  const go = async () => {
    if (busy) return;
    const ti = labTool(tool);
    const words = prompt.includes("[OBJECT]") ? prompt.replace("[OBJECT]", slot.trim() || "a vintage film camera") : prompt;
    if (ti.needsImage && !current) return setError("Add a picture first: tap the photo button.");
    if (tool === "video" && !video) return setError("Add a video first: tap the photo button.");
    if (ti.wantsPrompt && !ti.optional && !words.trim() && tool !== "video") return setError("Add a few words first.");
    const markPng = brushOn ? mark.current?.png() ?? undefined : undefined;
    if (tool === "mark" && !markPng) return setError("Paint over the part to change first.");
    setError(null);
    setNote(null);
    setBusy(true);
    setRuns(null);
    abort.current = new AbortController();
    const base: Omit<RunInput, "model"> = {
      tool,
      prompt: words,
      aspect,
      src: ti.needsImage || (tool === "glass" && current && current.kind !== "glass") ? current?.url : undefined,
      mark: markPng,
      refs: refs.length && (tool === "create" || tool === "edit" || tool === "video") ? refs : undefined,
      video: tool === "video" ? video?.video : undefined,
      frames: tool === "video" ? video?.frames : undefined,
      palette: palette.length ? palette : undefined,
      font: font || undefined,
      scene: tool === "scene" && !words.trim() ? scene : undefined,
      hd,
      search: search && tool === "create" ? true : undefined,
    };
    const results = await Promise.all(
      models.map(async (m): Promise<Run> => {
        try {
          const previous = current?.model === "nano" && m === "nano" ? current.turn : undefined;
          const r = await runApi({ ...base, model: m, previous }, abort.current!.signal);
          return { model: m, outputs: r.outputs, usd: r.usd, ms: r.ms, turn: r.turn, note: r.note };
        } catch (e) {
          const err = e as Error & { limit?: boolean };
          if (err.name === "AbortError") return { model: m, outputs: [], usd: 0, ms: 0, error: "Stopped." };
          return { model: m, outputs: [], usd: 0, ms: 0, error: err.message };
        }
      }),
    );
    setBusy(false);
    setSpent((s) => s + results.reduce((a, r) => a + r.usd, 0));
    setLeft((l) => (l === null ? l : Math.max(0, l - models.length)));
    const good = results.filter((r) => r.outputs.length);
    if (!good.length) {
      const msg = results.map((r) => r.error).filter(Boolean)[0] ?? "Nothing came back.";
      const other = results.length === 1 && results[0].model === "nano" && labTool(tool).models.includes("sunburst") ? " You can try Sunburst instead." : "";
      setError(msg + other);
      return;
    }
    mark.current?.clear();
    if (results.length > 1) setRuns(results);
    const firstNote = good.find((r) => r.note)?.note;
    if (firstNote) setNote(firstNote);
    await show(good[0]);
    if (tool === "create" || tool === "vector" || tool === "animate" || tool === "video") {
      // What was made is now the picture to keep working on.
      if (tool === "create" || tool === "video") setTool("edit");
      setPrompt("");
    }
  };

  const toolRow = LAB_TOOLS.filter((t) => !t.hidden);
  // Keep the picked tool's chip in view, e.g. after a link like ?tool=glass on a phone.
  useEffect(() => {
    const row = toolRowRef.current;
    const b = row?.querySelector<HTMLElement>("[data-on]");
    if (!row || !b) return;
    const left = b.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + b.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollTo({ left: Math.max(0, left - 24), behavior: "smooth" });
  }, [tool]);
  const styleOn = palette.length > 0 || !!font;

  return (
    <div className="fixed inset-0 flex flex-col bg-stage pt-[env(safe-area-inset-top)]">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 px-4">
        <div className="min-w-0">
          <Link href="/playground" className="font-display text-[22px] leading-none tracking-wide">
            PLAYGROUND
          </Link>
          <p className="mt-0.5 truncate text-[11px] text-mute">
            <Link href="/models/nano-banana-3" className="underline-offset-2 hover:underline">Nano Banana 3</Link>
            {" · "}
            <Link href="/models/openai" className="underline-offset-2 hover:underline">GPT Image 2.6</Link>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="dot-num text-[13px] text-mute" title="Spent this visit">{money(spent).replace("<1¢", "0¢")}</span>
          <button type="button" onClick={() => setStudio3d(true)} className="glass h-10 rounded-full px-3 text-[13px] font-medium">
            3D
          </button>
          <button type="button" onClick={() => setSheet("ideas")} className="glass-cta h-10 rounded-full px-3.5 text-[13px] font-medium">
            Ideas
          </button>
        </div>
      </header>

      {/* The picture */}
      <main className="relative min-h-0 flex-1 px-3 pb-2">
        {glass ? (
          <GlassViewer {...glass} />
        ) : alive ? (
          <div className="relative h-full w-full">
            {solid ? <MeshViewer color={alive.color} depth={alive.depth} normal={alive.normal} /> : <AliveViewer color={alive.color} depth={alive.depth} normal={alive.normal} />}
            <div className="absolute left-1/2 top-3 flex -translate-x-1/2 gap-1 rounded-full p-1 glass">
              <button type="button" onClick={() => setSolid(true)} className={`h-8 rounded-full px-3 text-[12px] font-medium ${solid ? "bg-ink text-white" : ""}`}>
                3D mesh
              </button>
              <button type="button" onClick={() => setSolid(false)} className={`h-8 rounded-full px-3 text-[12px] font-medium ${solid ? "" : "bg-ink text-white"}`}>
                Tilt
              </button>
            </div>
          </div>
        ) : runs && runs.length > 1 ? (
          <div className="grid h-full grid-rows-2 gap-2 sm:grid-cols-2 sm:grid-rows-1">
            {runs.map((r) => {
              const o = r.outputs.find((x) => x.kind !== "layer") ?? r.outputs[0];
              return (
                <button key={r.model} type="button" onClick={() => void show(r)} className={`relative min-h-0 overflow-hidden rounded-2xl bg-white ring-1 ${current?.url === o?.url ? "ring-2 ring-ink" : "ring-line"}`}>
                  {o ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={o.url} alt={`${labModel(r.model).name} result`} className={`h-full w-full object-contain ${o.mime === "image/png" ? checker : ""}`} />
                  ) : (
                    <span className="grid h-full place-items-center px-4 text-center text-[13px] text-mute">{r.error}</span>
                  )}
                  <span className="glass absolute top-2 left-2 rounded-full px-2.5 py-1 text-[11px] font-medium">
                    {labModel(r.model).short} · {(r.ms / 1000).toFixed(0)}s · {money(r.usd)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div ref={stage} className="flex h-full w-full items-center justify-center">
            {current ? (
              <div className="relative overflow-hidden rounded-2xl shadow-[0_10px_40px_rgb(0_0_0/0.14)]" style={{ width: box.width || undefined, height: box.height || undefined }}>
                {layers ? (
                  layers.outs.map((o, i) =>
                    layers.hidden.has(i) ? null : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={o.url} src={o.url} alt={o.label ?? "Layer"} className="absolute inset-0 h-full w-full object-contain" style={{ zIndex: i }} />
                    ),
                  )
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={current.url} alt="Your picture" className={`h-full w-full object-contain ${current.mime === "image/png" || current.kind === "svg" ? checker : "bg-white"}`} />
                )}
                {layers && <div className={`absolute inset-0 -z-10 ${checker}`} />}
                {brushOn && !busy && <MarkCanvas ref={mark} width={Math.min(1536, current.w)} height={Math.round((Math.min(1536, current.w) * current.h) / current.w)} brush={brush} onChange={setPainted} />}
                {busy && (
                  <div className="dither-wave absolute inset-0 grid place-items-center bg-white/40">
                    <span className="glass rounded-full px-4 py-2 text-[13px]">
                      {models.map((m) => labModel(m).short).join(" + ")} · <span className="dot-num">{elapsed}s</span>
                    </span>
                  </div>
                )}
                <div className="absolute top-2 right-2 flex gap-1.5">
                  {current.label && <span className="glass rounded-full px-2.5 py-1 text-[11px] font-medium">{current.label}</span>}
                  <a href={downloadHref(current.url)} download="playground" className="glass grid h-9 w-9 place-items-center rounded-full text-[15px]" aria-label="Save the picture">
                    ↓
                  </a>
                </div>
              </div>
            ) : busy ? (
              <div className="dither-wave grid aspect-[3/4] w-[min(80vw,420px)] place-items-center rounded-2xl bg-white ring-1 ring-line">
                <span className="text-[13px] text-mute">
                  {models.map((m) => labModel(m).name).join(" and ")} · <span className="dot-num">{elapsed}s</span>
                </span>
              </div>
            ) : (
              <div className="max-w-[340px] text-center">
                <p className="font-display text-[44px] leading-[0.95] tracking-wide">MAKE ANYTHING</p>
                <p className="mt-3 text-[14px] leading-snug text-mute">Google&apos;s and OpenAI&apos;s best image models, side by side. Start with words, a photo or a video.</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => file.current?.click()} className={`${chip} ${off}`}>
                    Upload a photo
                  </button>
                  <button type="button" onClick={() => setSheet("ideas")} className={`${chip} ${off}`}>
                    See what&apos;s possible
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {layers && !alive && (
          <div className={`absolute bottom-3 left-1/2 flex max-w-[94%] -translate-x-1/2 gap-1.5 overflow-x-auto rounded-full p-1 glass ${noBar}`}>
            {layers.outs.map((o, i) => (
              <button
                key={o.url}
                type="button"
                onClick={() => setLayers((l) => (l ? { ...l, hidden: new Set(l.hidden.has(i) ? [...l.hidden].filter((x) => x !== i) : [...l.hidden, i]) } : l))}
                className={`h-8 shrink-0 rounded-full px-3 text-[12px] font-medium ${layers.hidden.has(i) ? "text-mute line-through" : "bg-ink text-white"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
      </main>

      {/* History */}
      {history.length > 0 && (
        <div className={`flex shrink-0 gap-1.5 overflow-x-auto px-3 pb-2 ${noBar}`}>
          {history.map((p) => (
            <button
              key={p.url}
              type="button"
              onClick={() => {
                setCurrent(p);
                setRuns(null);
                setLayers(null);
                setAlive(null);
                setGlass(null);
              }}
              className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-white ring-1 ${current?.url === p.url ? "ring-2 ring-ink" : "ring-line"}`}
              aria-label="Open this earlier result"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}

      {/* The dock */}
      <section className="glass-panel shrink-0 rounded-t-[28px] px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {/* Model */}
        <div className="grid grid-cols-4 gap-1 rounded-full bg-black/[0.05] p-1">
          {([...LAB_MODELS.map((m) => m.key), "both"] as Pick[]).map((m) => {
            const ok = m === "both" ? info.models.includes("nano") && info.models.includes("sunburst") : info.models.includes(m);
            return (
              <button
                key={m}
                type="button"
                onClick={() => {
                  if (!ok) {
                    const first = LAB_TOOLS.find((t) => (m === "both" ? t.models.includes("nano") && t.models.includes("sunburst") : t.models.includes(m)) && t.needsImage === info.needsImage);
                    if (first) setTool(first.key);
                  }
                  setPick(m);
                }}
                className={`h-9 rounded-full text-[13px] font-medium transition ${pick === m ? "bg-white shadow-sm" : ok ? "text-ink" : "text-mute/60"}`}
              >
                {m === "both" ? "Both" : labModel(m).short}
              </button>
            );
          })}
        </div>

        {/* Tool */}
        <div ref={toolRowRef} className={`-mx-3 mt-2 flex gap-1.5 overflow-x-auto px-3 ${noBar}`}>
          {toolRow.map((t) => {
            const usable = pick === "both" ? t.models.includes("nano") && t.models.includes("sunburst") : t.models.includes(pick);
            return (
              <button key={t.key} type="button" data-on={tool === t.key || undefined} onClick={() => chooseTool(t.key)} className={`${chip} ${tool === t.key ? on : off} ${usable ? "" : "opacity-50"}`} title={t.line}>
                {t.name}
              </button>
            );
          })}
          <button type="button" onClick={() => setStudio3d(true)} className={`${chip} ${off}`} title="Texture a 3D model">
            Paint 3D
          </button>
        </div>
        <p className="mt-1.5 truncate text-[12px] text-mute">{info.line}</p>

        {/* What this tool needs */}
        <div className={`-mx-3 mt-1.5 flex items-center gap-1.5 overflow-x-auto px-3 ${noBar}`}>
          {(tool === "create" || tool === "vector" || tool === "animate" || (tool === "glass" && !current)) &&
            ASPECTS.filter((a) => pick === "nano" || tool !== "animate" || !a.includes("4")).map((a) => (
              <button key={a} type="button" onClick={() => setAspect(a)} className={`h-8 shrink-0 rounded-full px-2.5 font-mono text-[11px] ${aspect === a ? on : off}`}>
                {a}
              </button>
            ))}
          {tool === "scene" &&
            SCENES.map((s) => (
              <button key={s.key} type="button" onClick={() => setScene(s.key)} className={`h-8 shrink-0 rounded-full px-3 text-[12px] font-medium ${scene === s.key && !prompt.trim() ? on : off}`}>
                {s.name}
              </button>
            ))}
          {brushOn && current && (
            <>
              <label className="flex h-8 shrink-0 items-center gap-2 rounded-full bg-white px-3 text-[12px] ring-1 ring-line">
                Brush
                <input type="range" min={8} max={80} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="w-20 accent-[#141414]" aria-label="Brush size" />
              </label>
              <button type="button" onClick={() => mark.current?.clear()} className={`h-8 shrink-0 rounded-full px-3 text-[12px] ${off}`} disabled={!painted}>
                Clear
              </button>
              {tool === "cutout" && <span className="shrink-0 text-[11px] text-mute">Paint to pick, or name it</span>}
            </>
          )}
          {tool === "video" && video && (
            <span className="flex h-8 shrink-0 items-center gap-2 rounded-full bg-white pr-3 text-[12px] ring-1 ring-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={video.poster} alt="" className="h-8 w-8 rounded-full object-cover" />
              {video.video ? "Clip ready" : `${video.frames?.length ?? 0} frames`}
              <button type="button" onClick={() => setVideo(null)} aria-label="Remove the video" className="text-mute">
                ✕
              </button>
            </span>
          )}
          {(tool === "create" || tool === "edit" || tool === "video") && (
            <>
              {refs.map((r, i) => (
                <button key={i} type="button" onClick={() => setRefs((x) => x.filter((_, j) => j !== i))} className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full ring-1 ring-line" aria-label="Remove this reference">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
              <button type="button" onClick={() => refFile.current?.click()} className={`h-8 shrink-0 rounded-full px-3 text-[12px] ${off}`}>
                + Reference
              </button>
            </>
          )}
          {["create", "edit", "scene", "vector", "animate", "video", "mark"].includes(tool) && (
            <button type="button" onClick={() => setSheet("style")} className={`h-8 shrink-0 rounded-full px-3 text-[12px] ${styleOn ? on : off}`}>
              {styleOn ? "Style ●" : "Colours & type"}
            </button>
          )}
          {tool !== "upscale" && tool !== "layers" && tool !== "depth" && (
            <button type="button" onClick={() => setHd((x) => !x)} className={`h-8 shrink-0 rounded-full px-3 text-[12px] ${hd ? on : off}`}>
              HD
            </button>
          )}
          {tool === "create" && models.includes("nano") && (
            <button type="button" onClick={() => setSearch((x) => !x)} className={`h-8 shrink-0 rounded-full px-3 text-[12px] ${search ? on : off}`} title="Let Nano Banana 3 look things up on Google first">
              Live facts
            </button>
          )}
        </div>

        {/* Words */}
        {prompt.includes("[OBJECT]") && (
          <input
            value={slot}
            onChange={(e) => setSlot(e.target.value)}
            placeholder="Object: a vintage film camera"
            aria-label="The object for this template"
            className="mt-2 h-11 w-full rounded-2xl bg-white px-3.5 text-[15px] ring-1 ring-line outline-none focus:ring-ink"
          />
        )}
        <div className="mt-2 flex items-end gap-2">
          <button type="button" onClick={() => file.current?.click()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white ring-1 ring-line" aria-label="Add a photo or video">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <rect x="3" y="5" width="18" height="14" rx="3" />
              <circle cx="9" cy="11" r="2" />
              <path d="m21 16-5-5-8 8" />
            </svg>
          </button>
          {info.wantsPrompt ? (
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void go();
                }
              }}
              rows={prompt.length > 70 ? 3 : 1}
              placeholder={info.placeholder}
              aria-label="Your words"
              className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl bg-white px-3.5 py-[11px] text-[16px] leading-snug ring-1 ring-line outline-none focus:ring-ink"
            />
          ) : (
            <p className="flex min-h-11 flex-1 items-center text-[13px] text-mute">{current ? "Ready when you are." : "Add a picture to start."}</p>
          )}
          {busy ? (
            <button type="button" onClick={() => abort.current?.abort()} className="h-11 shrink-0 rounded-full bg-white px-4 text-sm font-medium ring-1 ring-line">
              Stop
            </button>
          ) : (
            <button type="button" onClick={go} className="glass-cta h-11 shrink-0 rounded-full px-4 text-sm font-medium">
              Go <span className="dot-num ml-1 text-[11px] opacity-70">{money(cost)}</span>
            </button>
          )}
        </div>
        {(error || note || left !== null) && (
          <p className={`mt-1.5 text-[11px] ${error ? "text-accent" : "text-mute"}`} role={error ? "alert" : undefined}>
            {error ?? note ?? (left !== null && left < 900 ? `${left} free tries left today` : "")}
          </p>
        )}
        <input ref={file} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => void onUpload(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
        <input ref={refFile} type="file" accept="image/*" className="hidden" onChange={(e) => void onRef(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
      </section>

      {sheet === "style" && (
        <Sheet title="Colours and type" onClose={() => setSheet(null)}>
          <p className="text-[13px] text-mute">Pick exact colours and a typeface. Both models keep to them.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {palette.map((c, i) => (
              <label key={i} className="relative h-11 w-11 overflow-hidden rounded-full ring-1 ring-line" style={{ background: c }}>
                <input type="color" value={c} onChange={(e) => setPalette((p) => p.map((x, j) => (j === i ? e.target.value : x)))} className="absolute inset-0 opacity-0" aria-label={`Colour ${i + 1}`} />
              </label>
            ))}
            {palette.length < 6 && (
              <button type="button" onClick={() => setPalette((p) => [...p, ["#d6321a", "#0f1b2d", "#f2e8d5", "#2f80ed", "#f2c14e", "#141414"][p.length]])} className={`${chip} ${off}`}>
                + Colour
              </button>
            )}
            {palette.length > 0 && (
              <button type="button" onClick={() => setPalette([])} className="text-[13px] text-mute">
                Clear
              </button>
            )}
          </div>
          {palette.length > 0 && <p className="dot-num mt-2 text-[12px] text-mute">{palette.join("  ")}</p>}
          <p className="mt-4 text-[13px] font-medium">Lettering</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {FONTS.map((f) => (
              <button key={f.key} type="button" onClick={() => setFont(f.key)} className={`${chip} ${font === f.key ? on : off}`}>
                {f.name}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {sheet === "ideas" && (
        <Sheet title="What's possible" onClose={() => setSheet(null)} tall>
          <Techniques
            onTry={async (t: TryIt) => {
              setSheet(null);
              setRuns(null);
              setLayers(null);
              setAlive(null);
              setGlass(null);
              if (t.tool === "paint3d") return setStudio3d(true);
              setPick(t.model);
              setTool(t.tool);
              setPrompt(t.prompt ?? "");
              if (t.aspect) setAspect(t.aspect);
              if (t.scene) setScene(t.scene);
              if (t.src) {
                const s = await sizeOf(t.src);
                setCurrent({ url: t.src, ...s, mime: "image/png", kind: "image" });
              }
              if (t.result) await show({ model: t.model, outputs: t.result, usd: 0, ms: 0 });
            }}
          />
        </Sheet>
      )}

      {studio3d && <Paint3D onClose={() => setStudio3d(false)} onSpent={(u) => setSpent((s) => s + u)} />}
    </div>
  );
}

function Sheet({ title, children, onClose, tall }: { title: string; children: React.ReactNode; onClose: () => void; tall?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end bg-black/25" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`flex flex-col rounded-t-[28px] bg-paper pb-[env(safe-area-inset-bottom)] shadow-2xl ${tall ? "h-[88dvh]" : "max-h-[80dvh]"}`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between px-5">
          <p className="text-[17px] font-semibold">{title}</p>
          <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-black/[0.05]" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </div>
  );
}
