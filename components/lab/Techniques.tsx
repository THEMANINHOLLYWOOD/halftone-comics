"use client";

import type { RunOutput } from "@/lib/lab/run";
import type { LabAspect, LabModel, LabTool } from "@/lib/lab/models";
import { SHOWCASE, type Showcase } from "@/lib/lab/showcase";
import { ShowcaseCard } from "./ShowcaseCard";
import { mainOf, useShowcase } from "./useShowcase";

export interface TryIt {
  model: LabModel;
  tool: LabTool;
  prompt?: string;
  aspect?: LabAspect;
  scene?: string;
  src?: string;
  result?: RunOutput[];
}

/** The live feed of techniques first, then every feature of both models. */
export function Techniques({ onTry }: { onTry: (t: TryIt) => void }) {
  const { examples, techniques, loading } = useShowcase();
  const feed = techniques.length ? techniques : SHOWCASE.filter((s) => s.page === "feed");
  const groups: { title: string; line: string; items: Showcase[] }[] = [
    { title: "New this week", line: "What people are discovering with Nano Banana 3, rebuilt with our own examples. Updated every day.", items: feed },
    { title: "Nano Banana 3", line: "Google's model, feature by feature.", items: SHOWCASE.filter((s) => s.page === "nano") },
    { title: "GPT Image 2.6", line: "OpenAI's Sunburst and Flare.", items: SHOWCASE.filter((s) => s.page === "openai") },
  ];
  return (
    <div className="space-y-7">
      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="font-display text-[26px] leading-none tracking-wide">{g.title.toUpperCase()}</h2>
          <p className="mt-1.5 text-[13px] text-mute">{g.line}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {g.items.map((s) => {
              const src = s.from ? mainOf(examples[s.from]) : undefined;
              return (
                <ShowcaseCard
                  key={s.id}
                  s={s}
                  example={examples[s.sameExampleAs ?? s.id]}
                  loading={loading}
                  src={src}
                  onTry={() => onTry({ model: s.model, tool: s.tool, prompt: s.prompt, aspect: s.aspect, scene: s.scene, src, result: s.sameExampleAs || s.tool === "glass" ? examples[s.sameExampleAs ?? s.id]?.outputs : undefined })}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
