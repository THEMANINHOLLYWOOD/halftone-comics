// People's styles, kept in one shared list so everyone sees each new one at
// once (see ./style-shape.ts for what a style may hold).

import { askJson } from "./gemini";
import { cleanStyle, isUserStyleId, STYLE_SCHEMA, styleIdFor, styleSystem, type UserStyle } from "./style-shape";
import { readJson, writeJson, WriteConflictError } from "./storage";

const LIST = "styles/index.json";
/** Oldest styles nobody has used go first once the list is this long. */
const KEEP = 240;

async function readList(): Promise<{ styles: UserStyle[]; etag: string }> {
  const read = await readJson<{ styles?: unknown[] }>(LIST);
  const styles = (read?.data.styles ?? [])
    .map((raw) => cleanStyle(raw, String((raw as { id?: unknown })?.id ?? "")))
    .filter((s): s is UserStyle => !!s);
  return { styles, etag: read?.etag ?? "" };
}

/** Change the list, retrying when someone else wrote it first. */
async function changeList<T>(change: (styles: UserStyle[]) => { styles: UserStyle[]; result: T }): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { styles, etag } = await readList();
    const next = change(styles);
    try {
      await writeJson(LIST, { styles: next.styles }, { ifMatch: etag });
      return next.result;
    } catch (error) {
      if (!(error instanceof WriteConflictError)) throw error;
    }
  }
  throw new Error("The styles are busy. Try again in a moment.");
}

/** Everyone's styles, newest first. */
export async function listStyles(): Promise<UserStyle[]> {
  const { styles } = await readList();
  return styles.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function findStyle(id: string): Promise<UserStyle | null> {
  if (!isUserStyleId(id)) return null;
  const { styles } = await readList();
  return styles.find((s) => s.id === id) ?? null;
}

/** Write a style out from a few words, and add it for everyone. */
export async function createStyle(options: { name?: string; look: string; by?: string }): Promise<UserStyle> {
  const look = options.look.replace(/\s+/g, " ").trim().slice(0, 800);
  if (look.length < 3) throw new Error("Describe the look in a few words.");
  const asked = (options.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const raw = await askJson({
    system: styleSystem(),
    prompt: `${asked ? `Its name: ${asked}.\n` : ""}The look they want: ${look}`,
    schema: STYLE_SCHEMA,
    timeoutMs: 40_000,
  });
  const name = asked || String(raw.name ?? "");
  const style = cleanStyle({ ...raw, name }, styleIdFor(name), options.by ?? "");
  if (!style) throw new Error("That style could not be written. Try describing it another way.");
  return changeList((styles) => {
    let kept = [style, ...styles.filter((s) => s.id !== style.id)];
    if (kept.length > KEEP) {
      const spare = kept.filter((s) => s.uses === 0 && s.id !== style.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const drop = new Set(spare.slice(0, kept.length - KEEP).map((s) => s.id));
      kept = kept.filter((s) => !drop.has(s.id)).slice(0, KEEP);
    }
    return { styles: kept, result: style };
  });
}

/** A comic was made in it: one more wear. Never fails the comic. */
export async function wornStyle(id: string): Promise<void> {
  try {
    await changeList((styles) => ({ styles: styles.map((s) => (s.id === id ? { ...s, uses: s.uses + 1 } : s)), result: undefined }));
  } catch {
    // Counting is only for show.
  }
}
