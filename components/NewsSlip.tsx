"use client";

import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { markSeen, NEWS, newsToShow, subscribeNews, type News } from "@/lib/news";
import { IconClose } from "./icons";

interface Props {
  /** The houses this server can draw with (news about one it cannot is not shown). */
  keys: { openai: boolean; gemini: boolean };
  /** Its button was pressed: open the composer on the house the news is about. */
  onTry(news: News): void;
}

const line = (i: number) => ({ "--i": i }) as CSSProperties;

/**
 * What is new, said once (lib/news.ts): a slip that settles in under the Make
 * button after the page has come to rest, and leaves the way it came. Closing
 * it, or taking it up on its offer, is remembered on this device.
 */
export function NewsSlip({ keys, onTry }: Props) {
  const showing = useSyncExternalStore(
    subscribeNews,
    () => newsToShow(keys),
    () => "",
  );
  // Once read it is remembered at once; the slip stays drawn only until it has left.
  const [leaving, setLeaving] = useState<string | null>(null);
  const news = NEWS.find((item) => item.id === (leaving ?? showing));
  if (!news) return null;

  const leave = () => {
    setLeaving(news.id);
    markSeen(news.id);
  };

  return (
    <aside
      aria-label="New here"
      data-leaving={leaving ? "" : undefined}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) setLeaving(null);
      }}
      className="news-slip absolute top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] right-3 z-24 w-68 rounded-2xl bg-paper px-4 pt-3 pb-4 shadow-[0_22px_44px_-22px_rgb(0_0_0/0.45)] ring-1 ring-line sm:top-[4.75rem] sm:right-6"
    >
      {/* It points at the Make button: that is where its offer leads. */}
      <i aria-hidden className="absolute -top-[5px] right-4 h-3 w-3 rotate-45 rounded-tl-[3px] border-t border-l border-line bg-paper" />

      <div className="news-line flex items-center justify-between" style={line(0)}>
        <span className="flex items-center gap-1.5 font-mono text-[10.5px] tracking-[0.16em] text-accent uppercase">
          <i aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent" />
          New
        </span>
        <button
          type="button"
          onClick={leave}
          aria-label="Close"
          title="Close"
          className="-mt-1 -mr-2.5 grid h-10 w-10 place-items-center rounded-full text-mute transition-colors hover:bg-ink/5 hover:text-ink"
        >
          <IconClose size={16} />
        </button>
      </div>

      <h2 className="news-line font-display text-[27px] leading-[1.05] tracking-wide uppercase" style={line(1)}>
        {news.title}
      </h2>
      <p className="news-line mt-1.5 text-[13px] leading-snug text-mute" style={line(2)}>
        {news.line}
      </p>
      <div className="news-line mt-3.5" style={line(3)}>
        <button
          type="button"
          onClick={() => {
            leave();
            onTry(news);
          }}
          className="h-10 rounded-full bg-ink px-4 text-[13px] text-paper shadow-[0_8px_20px_-12px_rgb(0_0_0/0.7)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-[1.03] active:scale-[0.97]"
        >
          {news.action}
        </button>
      </div>
    </aside>
  );
}
