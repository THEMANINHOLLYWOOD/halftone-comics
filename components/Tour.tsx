"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { IconEdit, IconFilm, IconShare } from "./icons";

interface Props {
  /** Real pages from the shelf, to show the walkthrough with (w640 urls). */
  pictures: string[];
  onDone(): void;
}

/** Each scene's length: seven scenes make about thirty seconds. */
const SCENE_MS = 4300;

const delay = (s: number) => ({ animationDelay: `${s}s` }) as CSSProperties;

/**
 * A walk through everything the site does, shown once on a first visit: about
 * thirty seconds, seven short scenes, each a small moving picture of the real
 * thing, drawn with real pages from the shelf. Skip leaves at any moment; a tap
 * moves on. Where the reader asks for less motion each scene is shown still and
 * waits for Next.
 */
export function Tour({ pictures, onDone }: Props) {
  const [at, setAt] = useState(0);
  const [still, setStill] = useState(false);
  const skip = useRef<HTMLButtonElement>(null);
  const pic = (i: number) => (pictures.length ? pictures[i % pictures.length] : undefined);

  const scenes: { title: string; line: string; art: ReactNode }[] = [
    {
      title: "Just ask",
      line: "One chat does everything. Type an idea, add a photo, video or script, or tap a suggestion.",
      art: <SceneMake />,
    },
    {
      title: "Watch it draw, live",
      line: "Each page appears the moment it's drawn, with what it cost.",
      art: <SceneBuild pic={pic} />,
    },
    {
      title: "Swipe to read",
      line: "Up for the next comic, sideways to turn the page. Tap to hide the buttons.",
      art: <SceneSwipe pic={pic} />,
    },
    {
      title: "Circle and say",
      line: "Tap Edit, circle anything on the page, and tell the chat what to change.",
      art: <SceneEdit pic={pic} />,
    },
    {
      title: "Your own style",
      line: "Pick a bold style, or describe your own. Everyone can wear the styles people make.",
      art: <SceneStyle />,
    },
    {
      title: "Everyone, live",
      line: "See who's here and watch new comics being made in real time.",
      art: <SceneLive pic={pic} />,
    },
    {
      title: "Save and share",
      line: "Download a looping video, or send a link to anyone.",
      art: <SceneShare pic={pic} />,
    },
  ];
  const last = at === scenes.length - 1;

  const next = useCallback(() => {
    if (last) onDone();
    else setAt((n) => n + 1);
  }, [last, onDone]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setStill(query.matches);
    sync();
    query.addEventListener("change", sync);
    skip.current?.focus();
    return () => query.removeEventListener("change", sync);
  }, []);

  // Moves on by itself, unless the reader wants things still (then Next does it).
  useEffect(() => {
    if (still || last) return;
    const timer = window.setTimeout(() => setAt((n) => n + 1), SCENE_MS);
    return () => window.clearTimeout(timer);
  }, [at, still, last]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDone();
      else if (event.key === "ArrowRight" || event.key === "Enter") next();
      else if (event.key === "ArrowLeft") setAt((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, onDone]);

  const scene = scenes[at];

  return (
    <div className="tour fixed inset-0 z-[70] flex flex-col bg-stage" role="dialog" aria-modal aria-label="A quick look around">
      {/* Where we are, story style, and the way out. */}
      <div className="flex flex-col gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex gap-1" aria-hidden>
          {scenes.map((s, i) => (
            <span key={s.title} className="h-[3px] flex-1 overflow-hidden rounded-full bg-ink/10">
              <span
                key={i === at ? `on-${at}` : "off"}
                className={`block h-full rounded-full bg-ink ${i < at ? "w-full" : i === at ? (still ? "w-full" : "tour-bar") : "w-0"}`}
                style={{ animationDuration: `${SCENE_MS}ms` }}
              />
            </span>
          ))}
        </div>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10.5px] tracking-[0.16em] text-mute uppercase">
            {at + 1} of {scenes.length}
          </span>
          <button ref={skip} type="button" onClick={onDone} className="glass h-10 rounded-full px-4 text-[13.5px] text-ink transition-transform active:scale-95">
            Skip
          </button>
        </div>
      </div>

      {/* The scene: a tap moves on. */}
      <button type="button" onClick={next} aria-label="Next" className="relative grid min-h-0 flex-1 place-items-center px-6 py-4">
        <div key={at} className="tour-scene h-full max-h-[440px] w-auto" style={{ aspectRatio: "9 / 16" }}>
          {scene.art}
        </div>
      </button>

      <div className="flex flex-col items-center gap-4 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]" aria-live="polite">
        <div key={at} className="tour-words text-center">
          <h2 className="font-display text-[32px] leading-none tracking-wide uppercase">{scene.title}</h2>
          <p className="mx-auto mt-2 max-w-[19rem] text-[14.5px] leading-snug text-mute">{scene.line}</p>
        </div>
        <button type="button" onClick={next} className="glass-cta h-12 w-full max-w-xs rounded-full text-[15px] font-medium transition-transform active:scale-[0.97]">
          {last ? "Start reading" : "Next"}
        </button>
      </div>
    </div>
  );
}

/** A small phone, the stage every scene is drawn on. */
function Phone({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`relative h-full w-full overflow-hidden rounded-[30px] bg-paper shadow-[0_30px_60px_-30px_rgb(0_0_0/0.45)] ring-1 ring-line ${className}`}>
      {children}
    </div>
  );
}

/** A real page from the shelf, or a dot field where there is none yet. */
function Art({ src, className = "", style }: { src?: string; className?: string; style?: CSSProperties }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a stored page, already sized
    <img src={src} alt="" draggable={false} className={`object-cover ${className}`} style={style} />
  ) : (
    <span className={`block build-shimmer ${className}`} style={style} />
  );
}

function SceneMake() {
  return (
    <Phone className="flex flex-col justify-end gap-2 p-3">
      <p className="tour-rise ml-auto max-w-[85%] rounded-2xl rounded-tr-md bg-ink px-3 py-2 text-[12px] leading-snug text-paper" style={delay(0.3)}>
        Make 3 comics: one Prestige, one Golden Age, different stories
      </p>
      <p className="tour-rise max-w-[88%] rounded-2xl rounded-tl-md bg-stage px-3 py-2 text-[12px] leading-snug text-ink" style={delay(1.2)}>
        Three comics, three stories. Change anything, then press Make.
      </p>
      {["Prestige", "Golden Age", "Noir"].map((name, i) => (
        <span key={name} className="tour-pop flex h-8 items-center gap-2 rounded-xl bg-white px-2.5 text-[11.5px] ring-1 ring-line" style={delay(1.7 + i * 0.3)}>
          <span className="h-3 w-3 rounded-full" style={{ background: ["#1f2a44", "#e8b923", "#0b0b0b"][i] }} />
          New comic · {name}
        </span>
      ))}
      <span className="tour-go flex h-9 items-center justify-center rounded-full bg-ink text-[12.5px] font-medium text-paper" style={delay(2.9)}>
        Make all 3
      </span>
      <div className="flex gap-1">
        {["Make it longer", "New style", "Show me around"].map((chip, i) => (
          <span key={chip} className="tour-chip flex h-7 flex-1 items-center justify-center rounded-full text-[9.5px] whitespace-nowrap" style={delay(3.3 + i * 0.15)}>
            {chip}
          </span>
        ))}
      </div>
    </Phone>
  );
}

function SceneStyle() {
  const tiles: [string, string, string, string][] = [
    ["Noir", "#0b0b0b", "#f4f1ea", "#c4161c"],
    ["Pop Art", "#ffd400", "#e4002b", "#0057b8"],
    ["Neon", "#ff2bd6", "#00e5ff", "#120a2a"],
    ["Woodcut", "#1a1410", "#b23a1e", "#e9dcc0"],
  ];
  return (
    <Phone className="flex flex-col justify-center gap-2 p-3">
      <span className="tour-press flex h-14 flex-col justify-center rounded-xl border-2 border-dashed border-ink/50 bg-white px-3 text-[12px] font-semibold uppercase" style={delay(0.2)}>
        + Make your own
      </span>
      <p className="tour-rise rounded-xl bg-white px-3 py-2 text-[11.5px] text-ink ring-1 ring-line" style={delay(0.8)}>
        <span className="tour-type inline-block max-w-full overflow-hidden align-bottom whitespace-nowrap" style={delay(1)}>
          Crayon on brown paper bags
        </span>
      </p>
      <div className="grid grid-cols-2 gap-2">
        <span className="tour-pop flex h-14 items-end rounded-xl p-1.5 ring-[3px] ring-ink" style={{ ...delay(2.3), background: "linear-gradient(135deg,#c98b4a 0 40%,#e94f37 40% 70%,#f6d860 70%)" }}>
          <span className="rounded bg-white/90 px-1.5 text-[9.5px] font-semibold uppercase">Crayon · by you</span>
        </span>
        {tiles.map(([name, a, b, c], i) => (
          <span key={name} className="tour-fill flex h-14 items-end rounded-xl p-1.5" style={{ ...delay(0.3 + i * 0.2), background: `linear-gradient(135deg,${a} 0 40%,${b} 40% 70%,${c} 70%)` }}>
            <span className="rounded bg-white/90 px-1.5 text-[9.5px] font-semibold uppercase">{name}</span>
          </span>
        ))}
      </div>
    </Phone>
  );
}

function SceneBuild({ pic }: { pic: (i: number) => string | undefined }) {
  return (
    <Phone className="flex flex-col items-center justify-center gap-4 p-5">
      <div className="grid w-full grid-cols-3 gap-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <span className="relative block aspect-[2/3] w-full overflow-hidden rounded-[3px] ring-1 ring-line">
              <span className="build-shimmer absolute inset-0" />
              <Art src={pic(i)} className="tour-fill absolute inset-0 h-full w-full" style={delay(0.4 + i * 0.5)} />
            </span>
            <span className="tour-pop font-mono text-[8.5px] text-mute tabular-nums" style={delay(0.6 + i * 0.5)}>
              {[4, 5, 3, 4, 6, 4][i]}¢
            </span>
          </div>
        ))}
      </div>
      <p className="glass flex items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-[11.5px]">
        <span className="dot-num rounded-full bg-ink/10 px-1.5 py-0.5 text-[12px] leading-none">6</span>
        Drawing your pages<span className="build-dots" aria-hidden />
      </p>
    </Phone>
  );
}

function SceneSwipe({ pic }: { pic: (i: number) => string | undefined }) {
  return (
    <Phone>
      <div className="tour-swipe absolute inset-0">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-full w-full flex-col items-center justify-center gap-2 px-3 pt-8 pb-5">
            <Art src={pic(i + 2)} className="aspect-[2/3] w-full rounded-[3px] shadow-[0_10px_24px_-14px_rgb(0_0_0/0.5)]" />
            <span className="flex gap-1">
              <i className="h-1 w-3 rounded-full bg-ink" />
              <i className="h-1 w-1 rounded-full bg-ink/30" />
              <i className="h-1 w-1 rounded-full bg-ink/30" />
            </span>
          </div>
        ))}
      </div>
      <span className="tour-finger absolute bottom-[22%] left-1/2 -ml-5 h-10 w-10 rounded-full bg-ink/15 ring-2 ring-white" aria-hidden />
    </Phone>
  );
}

function SceneEdit({ pic }: { pic: (i: number) => string | undefined }) {
  return (
    <Phone className="flex flex-col items-center justify-center gap-3 px-3">
      <div className="relative aspect-[2/3] w-[84%] overflow-hidden rounded-[3px] shadow-[0_10px_24px_-14px_rgb(0_0_0/0.5)]">
        <Art src={pic(3)} className="absolute inset-0 h-full w-full" />
        <span className="tour-box absolute top-[8%] left-[8%] h-[38%] w-[84%] rounded-[50%] border-[3px] border-solid border-accent" style={delay(0.9)} />
        <span className="tour-redraw absolute top-[8%] left-[8%] h-[38%] w-[84%] overflow-hidden rounded-md" style={delay(2)}>
          <Art src={pic(5)} className="h-full w-full" />
        </span>
      </div>
      <span className="tour-press flex h-9 w-[84%] items-center gap-1.5 rounded-full bg-white px-3 text-[11.5px] text-ink ring-1 ring-line" style={delay(0.3)}>
        <IconEdit size={14} />
        <span className="tour-type inline-block max-w-full overflow-hidden whitespace-nowrap" style={delay(1.2)}>
          Make the sky stormy here
        </span>
      </span>
    </Phone>
  );
}

function SceneLive({ pic }: { pic: (i: number) => string | undefined }) {
  const people = [
    { name: "Maya", color: "#d6321a", path: "tour-walk-a" },
    { name: "Leo", color: "#1f6feb", path: "tour-walk-b" },
    { name: "Sam", color: "#1a7f37", path: "tour-walk-c" },
  ];
  return (
    <Phone className="flex flex-col items-center justify-center gap-3 px-3 pt-8">
      <div className="absolute top-3 right-3 flex -space-x-2">
        {people.map((p, i) => (
          <span key={p.name} className="tour-pop grid h-7 w-7 place-items-center rounded-full text-[10px] font-semibold text-white ring-2 ring-paper" style={{ background: p.color, ...delay(0.2 + i * 0.25) }}>
            {p.name[0]}
          </span>
        ))}
      </div>
      <div className="relative aspect-[2/3] w-[84%] overflow-hidden rounded-[3px] shadow-[0_10px_24px_-14px_rgb(0_0_0/0.5)]">
        <Art src={pic(0)} className="absolute inset-0 h-full w-full" />
      </div>
      {people.map((p) => (
        <span key={p.name} className={`${p.path} pointer-events-none absolute top-0 left-0 flex items-start`} aria-hidden>
          <svg width="16" height="18" viewBox="0 0 16 18">
            <path d="M1 1l13 7-6 1.5L5 16z" fill={p.color} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
          <span className="-ml-0.5 mt-3 rounded-full px-1.5 py-px text-[9px] font-medium text-white" style={{ background: p.color }}>
            {p.name}
          </span>
        </span>
      ))}
    </Phone>
  );
}

function SceneShare({ pic }: { pic: (i: number) => string | undefined }) {
  return (
    <Phone className="flex flex-col items-center justify-center gap-3 px-3">
      <div className="relative aspect-[2/3] w-[84%] overflow-hidden rounded-[3px] shadow-[0_10px_24px_-14px_rgb(0_0_0/0.5)]">
        <Art src={pic(2)} className="tour-breathe absolute inset-0 h-full w-full" />
      </div>
      <div className="flex items-center gap-2">
        <span className="tour-press glass grid h-9 w-9 place-items-center rounded-full" style={delay(0.6)}>
          <IconFilm size={16} />
        </span>
        <span className="tour-press glass grid h-9 w-9 place-items-center rounded-full" style={delay(2)}>
          <IconShare size={16} />
        </span>
      </div>
      <span className="tour-toast rounded-full bg-ink px-3 py-1.5 text-center text-[11px] text-paper" style={delay(1)}>
        Saved as a video
      </span>
    </Phone>
  );
}
