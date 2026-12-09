"use client";

import Link from "next/link";
import type { Example } from "@/lib/lab/examples";
import { labModel, money } from "@/lib/lab/models";
import { tryLink, type Showcase } from "@/lib/lab/showcase";
import { coverOf } from "./useShowcase";

const checker = "bg-[conic-gradient(#e9e9e5_25%,#fff_0_50%,#e9e9e5_0_75%,#fff_0)] bg-[length:18px_18px]";

/** One feature or technique: our own example, one line on why it matters, and a way to try it. */
export function ShowcaseCard({ s, example, src, loading, onTry, index }: { s: Showcase; example?: Example; src?: string; loading?: boolean; onTry?: () => void; index?: number }) {
  const cover = coverOf(example);
  const glassOut = example?.outputs.find((o) => o.kind === "glass");
  const depth = glassOut ? undefined : example?.outputs.find((o) => o.kind === "depth");
  const layers = example?.outputs.filter((o) => o.kind === "layer") ?? [];
  const href = tryLink(s, src);
  return (
    <article className="overflow-hidden rounded-3xl bg-white ring-1 ring-line">
      {(!s.noExample || s.sameExampleAs) && (
        <div className={`relative aspect-[4/3] w-full overflow-hidden ${cover ? checker : "bg-stage"}`}>
          {cover ? (
            glassOut ? (
              <div className="h-full w-full bg-[repeating-linear-gradient(45deg,#121212_0_14px,#f1eee6_14px_28px)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={glassOut.url} alt="See-through glass over stripes" className="h-full w-full object-contain mix-blend-multiply" loading="lazy" />
              </div>
            ) : layers.length > 1 ? (
              <div className="grid h-full grid-cols-3 gap-px bg-line">
                {layers.slice(0, 3).map((l) => (
                  <div key={l.url} className={`relative ${checker}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={l.url} alt={l.label ?? "Layer"} className="h-full w-full object-contain" loading="lazy" />
                    <span className="absolute bottom-1.5 left-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-medium">{l.label}</span>
                  </div>
                ))}
              </div>
            ) : depth ? (
              <div className="grid h-full grid-cols-2 gap-px bg-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cover} alt="The picture" className="h-full w-full object-cover" loading="lazy" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={depth.url} alt="Its depth map" className="h-full w-full object-cover" loading="lazy" />
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover} alt={s.title} className="h-full w-full object-contain" loading="lazy" />
            )
          ) : (
            <div className={`grid h-full place-items-center text-[12px] text-mute ${loading ? "dither-wave" : ""}`}>{loading ? "" : "Example coming soon"}</div>
          )}
          {example && (
            <span className="glass absolute top-2.5 left-2.5 rounded-full px-2.5 py-1 text-[10px] font-medium">
              {labModel(s.model).short} · {(example.ms / 1000).toFixed(0)}s · {money(example.usd)}
            </span>
          )}
        </div>
      )}
      <div className="flex items-start gap-3 p-4">
        {index !== undefined && <span className="dot-num pt-0.5 text-[13px] text-mute">{String(index + 1).padStart(2, "0")}</span>}
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] leading-snug font-semibold">{s.title}</h3>
          <p className="mt-1 text-[14px] leading-snug text-mute">{s.line}</p>
          {s.credit && (
            <a href={s.credit.url} target="_blank" rel="noreferrer noopener" className="mt-1.5 inline-block text-[12px] text-mute underline underline-offset-2">
              Seen first from {s.credit.handle ? `@${s.credit.handle.replace(/^@/, "")}` : s.credit.name}
            </a>
          )}
        </div>
        {onTry ? (
          <button type="button" onClick={onTry} className="glass-cta h-10 shrink-0 rounded-full px-4 text-[13px] font-medium">
            Try
          </button>
        ) : (
          <Link href={href} className="glass-cta grid h-10 shrink-0 place-items-center rounded-full px-4 text-[13px] font-medium">
            Try it
          </Link>
        )}
      </div>
    </article>
  );
}
