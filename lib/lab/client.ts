"use client";

// Browser helpers for the playground: shrink uploads so they fit in one
// request, take frames from long clips, and call the playground API.

import { accessToken } from "../session";
import type { RunInput, RunResult } from "./run";

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't open that picture."));
    img.src = src;
  });
}

/** A picture at most `max` px on the long side: PNG if it may be transparent, JPEG otherwise. */
export async function shrinkImage(file: Blob, max = 1536): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    const png = /png|webp|gif/.test(file.type);
    return c.toDataURL(png ? "image/png" : "image/jpeg", 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A short clip goes as it is; a longer one as key frames (one request holds about 4 MB). */
export async function videoInput(file: File): Promise<{ video?: string; frames?: string[]; poster: string }> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  await new Promise<void>((resolve, reject) => {
    v.onloadeddata = () => resolve();
    v.onerror = () => reject(new Error("Couldn't open that video."));
  });
  const grab = async (t: number, max: number) => {
    await new Promise<void>((resolve) => {
      v.onseeked = () => resolve();
      v.currentTime = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.05));
    });
    const scale = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82);
  };
  try {
    const poster = await grab(Math.min(0.5, v.duration / 2), 768);
    if (file.size <= 2.8 * 1024 * 1024 && /mp4|quicktime|webm/.test(file.type)) {
      return { video: await readAsDataUrl(file), poster };
    }
    const n = 6;
    const frames: string[] = [];
    for (let i = 0; i < n; i += 1) frames.push(await grab(((i + 0.5) / n) * v.duration, 640));
    return { frames, poster };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface ApiError extends Error {
  limit?: boolean;
}

export async function runApi(input: RunInput, signal?: AbortSignal): Promise<RunResult & { model: string }> {
  const token = accessToken();
  const res = await fetch("/api/lab", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(input),
    signal,
  });
  const json = await res.json().catch(() => ({ error: res.status === 413 ? "That was too big to send." : `Something went wrong (${res.status}).` }));
  if (!res.ok) {
    const e = new Error(json.error || "Something went wrong.") as ApiError;
    e.limit = !!json.limit;
    throw e;
  }
  return json;
}

export async function triesApi(): Promise<{ left: number; admin: boolean }> {
  const token = accessToken();
  const res = await fetch("/api/lab", { headers: token ? { authorization: `Bearer ${token}` } : {}, cache: "no-store" });
  return res.ok ? res.json() : { left: 0, admin: false };
}
