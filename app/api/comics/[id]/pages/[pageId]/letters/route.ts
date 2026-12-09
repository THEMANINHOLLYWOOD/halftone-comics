import { connection, NextResponse } from "next/server";
import { logCost, modelId } from "@/lib/costs";
import { apiKey, describeError, image, seeJson, text } from "@/lib/gemini";
import { fail } from "@/lib/http";
import { LETTERS_SCHEMA, LETTERS_SYSTEM, lettersPrompt, readMap, type LetterMap } from "@/lib/letters";
import { getComic, privatePath } from "@/lib/library";
import { pageNumber } from "@/lib/pages";
import { readBytes, readJson, writeJson } from "@/lib/storage";

export const maxDuration = 60;

type Context = { params: Promise<{ id: string; pageId: string }> };

/**
 * Where the words are on a drawn story page, so the editor can put a text box
 * over each balloon and caption. The drawing is looked at once; the answer is
 * kept with the comic's private files for as long as that drawing stands (a
 * redraw has a new revision, and is looked at afresh). When the page cannot be
 * looked at, the boxes come back as guesses (`guessed: true`) and nothing is
 * kept, so a later visit tries again.
 */
export async function GET(_request: Request, { params }: Context) {
  await connection();
  try {
    const { id, pageId } = await params;
    const comic = await getComic(id);
    const page = comic.pages.find((p) => p.id === pageId);
    const panels = page?.kind === "page" ? comic.script?.pages[pageNumber(comic.pages, pageId) - 1]?.panels : undefined;
    if (!page || !panels) return NextResponse.json({ error: "This sheet has no panels to find words in." }, { status: 404 });
    if (page.status !== "ready" || !page.rev) return NextResponse.json({ error: "This page is not drawn yet." }, { status: 409 });

    const kept = privatePath(id, `letters/${pageId}.r${page.rev}.json`);
    const known = await readJson<LetterMap>(kept);
    if (known) return NextResponse.json({ map: known.data, rev: page.rev });

    const guessed = () => NextResponse.json({ map: readMap(null, panels), rev: page.rev, guessed: true });
    if (!apiKey()) return guessed();
    const drawing = await readBytes(`comics/${id}/${pageId}.r${page.rev}.w1280.jpg`);
    if (!drawing) return guessed();
    try {
      const counted: Promise<void>[] = [];
      const answer = await seeJson({
        parts: [image(drawing, "image/jpeg"), text(lettersPrompt(panels))],
        system: LETTERS_SYSTEM,
        schema: LETTERS_SCHEMA,
        timeoutMs: 45_000,
        meter: (model, usage) => void counted.push(logCost(id, { kind: "letters", model: modelId(model), page: pageId, usage })),
      });
      await Promise.all(counted);
      const map = readMap(answer, panels);
      // An answer that found nothing is no better than a guess: do not keep it.
      if (!map.panels.some((p) => p.seen)) return guessed();
      await writeJson(kept, map);
      return NextResponse.json({ map, rev: page.rev });
    } catch (error) {
      console.warn(`[letters] ${id}/${pageId}: ${describeError(error)}`);
      return guessed();
    }
  } catch (error) {
    return fail(error);
  }
}
