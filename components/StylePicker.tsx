"use client";

// Choosing how a comic looks: "make your own" first, then big, bold tiles for
// the studio's styles, then the styles people have made, shared with everyone.

import { useState } from "react";
import { ERAS, type Era } from "@/lib/eras";
import { makeStyle, useMadeStyles } from "@/lib/use-styles";
import { IconPlus } from "./icons";

function Tile({ style, on, onPick, by }: { style: Era; on: boolean; onPick: () => void; by?: string }) {
  const [a, b, c] = style.swatch;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      title={style.blurb}
      className={`group relative flex h-[92px] w-[132px] shrink-0 flex-col justify-end overflow-hidden rounded-2xl p-2.5 text-left transition-transform duration-150 active:scale-[0.97] sm:w-auto ${
        on ? "ring-[3px] ring-ink ring-offset-2 ring-offset-paper" : "ring-1 ring-ink/10 hover:-translate-y-0.5"
      }`}
      style={{ background: `linear-gradient(135deg, ${a} 0%, ${a} 38%, ${b} 38%, ${b} 70%, ${c} 70%)` }}
    >
      <span
        aria-hidden
        className="absolute inset-0 opacity-30 mix-blend-multiply"
        style={{ backgroundImage: "radial-gradient(rgb(0 0 0 / 0.55) 1px, transparent 1.4px)", backgroundSize: "6px 6px" }}
      />
      <span className="relative rounded-lg bg-white/92 px-2 py-1 shadow-sm">
        <span className="block truncate font-display text-[15px] leading-none uppercase tracking-wide text-ink">{style.name}</span>
        <span className="mt-0.5 block truncate text-[10.5px] text-mute">{by ? `by ${by}` : style.years}</span>
      </span>
    </button>
  );
}

export function StylePicker({ value, onChange, by, compact }: { value: string; onChange: (id: string) => void; by?: string; compact?: boolean }) {
  const made = useMadeStyles();
  const [making, setMaking] = useState(false);
  const [look, setLook] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    if (look.trim().length < 3 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const style = await makeStyle(look.trim(), undefined, by);
      onChange(style.id);
      setLook("");
      setMaking(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const row = compact
    ? "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
    : "-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] sm:overflow-visible sm:px-0";

  return (
    <div className="min-w-0 space-y-3">
      <div className={row}>
        <button
          type="button"
          onClick={() => setMaking((m) => !m)}
          aria-expanded={making}
          className="flex h-[92px] w-[132px] shrink-0 flex-col items-start justify-between rounded-2xl border-2 border-dashed border-ink/40 bg-white p-2.5 text-left transition-colors hover:border-ink sm:w-auto"
        >
          <span className="grid h-8 w-8 place-items-center rounded-full bg-ink text-paper">
            <IconPlus size={18} />
          </span>
          <span className="font-display text-[15px] leading-none uppercase tracking-wide">Make your own</span>
        </button>
        {ERAS.map((style) => (
          <Tile key={style.id} style={style} on={style.id === value} onPick={() => onChange(style.id)} />
        ))}
      </div>

      {making && (
        <form
          className="rounded-2xl border border-line bg-white p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label className="block text-[13px] font-medium" htmlFor="own-style">
            Describe the look in your own words
          </label>
          <textarea
            id="own-style"
            value={look}
            onChange={(event) => setLook(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void create();
              }
            }}
            rows={2}
            maxLength={800}
            placeholder="Crayon drawings on brown paper bags, bright and messy"
            className="mt-2 w-full resize-none rounded-xl border border-line bg-paper px-3 py-2 text-[15px] outline-none focus:border-ink"
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-[12px] text-mute">Everyone will be able to use it.</p>
            <button
              type="submit"
              disabled={busy || look.trim().length < 3}
              className="h-10 shrink-0 rounded-full bg-ink px-4 text-[14px] font-medium text-paper disabled:opacity-40"
            >
              {busy ? "Making it…" : "Make style"}
            </button>
          </div>
          {error && <p className="mt-2 text-[13px] text-accent">{error}</p>}
        </form>
      )}

      {made.length > 0 && (
        <div>
          <p className="mb-2 text-[12px] font-medium tracking-wide text-mute uppercase">Made by people</p>
          <div className={row}>
            {made.slice(0, 48).map((style) => (
              <Tile key={style.id} style={style} by={style.by || undefined} on={style.id === value} onPick={() => onChange(style.id)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
