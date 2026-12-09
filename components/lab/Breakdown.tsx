"use client";

import Link from "next/link";
import { LAB_MODELS } from "@/lib/lab/models";
import { SHOWCASE } from "@/lib/lab/showcase";
import { ShowcaseCard } from "./ShowcaseCard";
import { mainOf, useShowcase } from "./useShowcase";

const COPY = {
  nano: {
    title: "NANO BANANA 3",
    line: "Google's newest image model. What changed, and only what matters.",
    models: ["nano"] as const,
    note: null,
    other: { href: "/models/openai", label: "GPT Image 2.6" },
  },
  openai: {
    title: "GPT IMAGE 2.6",
    line: "OpenAI's newest image models. Sunburst is the best; Flare is the fast one.",
    models: ["sunburst", "flare"] as const,
    note: "Sunburst for finals and hard edits. Flare for drafts: about half the price and done in seconds.",
    other: { href: "/models/nano-banana-3", label: "Nano Banana 3" },
  },
};

/** A minimal page that breaks one model down: each feature, our own example, and a way to try it. */
export function Breakdown({ page }: { page: "nano" | "openai" }) {
  const c = COPY[page];
  const { examples, loading } = useShowcase();
  const items = SHOWCASE.filter((s) => s.page === page);
  return (
    <div className="h-full overflow-y-auto bg-stage">
      <div className="mx-auto max-w-3xl px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(40px,env(safe-area-inset-bottom))]">
        <nav className="flex h-12 items-center justify-between text-[13px]">
          <Link href="/playground" className="font-medium">
            ← Playground
          </Link>
          <Link href={c.other.href} className="text-mute">
            {c.other.label} →
          </Link>
        </nav>
        <header className="mt-6 mb-8">
          <h1 className="font-display text-[56px] leading-[0.9] tracking-wide sm:text-[80px]">{c.title}</h1>
          <p className="mt-3 max-w-md text-[16px] leading-snug text-mute">{c.line}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {c.models.map((k) => {
              const m = LAB_MODELS.find((x) => x.key === k)!;
              return (
                <span key={k} className="rounded-full bg-white px-3 py-1.5 text-[12px] ring-1 ring-line">
                  {m.short} <span className="dot-num ml-1 text-mute">{m.id}</span>
                </span>
              );
            })}
          </div>
          {c.note && <p className="mt-4 max-w-md text-[14px] leading-snug">{c.note}</p>}
        </header>
        <div className="grid gap-4 sm:grid-cols-2">
          {items.map((s, i) => (
            <ShowcaseCard key={s.id} s={s} index={i} example={examples[s.sameExampleAs ?? s.id]} loading={loading} src={s.from ? mainOf(examples[s.from]) : undefined} />
          ))}
        </div>
        <p className="mt-10 text-center text-[12px] text-mute">Every picture here was made by the model named on it, once, and kept. Prices are what that run cost.</p>
      </div>
    </div>
  );
}
