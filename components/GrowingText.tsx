"use client";

import { useLayoutEffect, useRef, type Ref, type TextareaHTMLAttributes } from "react";

interface Props extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> {
  ref?: Ref<HTMLTextAreaElement>;
  value: string;
  onChange(value: string): void;
  /** Tallest it grows, in pixels, before it scrolls instead. */
  maxHeight?: number;
}

/** A text box that is as tall as what is written in it. */
export function GrowingText({ ref, value, onChange, maxHeight = 360, className = "", ...rest }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight + 2, maxHeight)}px`;
    };
    fit();
    // The same words wrap differently when the box gets wider or narrower.
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [value, maxHeight]);
  return (
    <textarea
      ref={(el) => {
        box.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) ref.current = el;
      }}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`resize-none ${className}`}
      {...rest}
    />
  );
}
