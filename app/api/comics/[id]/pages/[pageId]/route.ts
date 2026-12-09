import { after, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { MODEL_ID, publicArtist } from "@/lib/artists";
import { cleanLine, cleanPanels } from "@/lib/edits";
import { fail, selfOrigin } from "@/lib/http";
import { lockedOut } from "@/lib/maker";
import { cleanMarks } from "@/lib/marks";
import { readUploads } from "@/lib/material";
import { editPage, removePage, runJob, type PageEdit } from "@/lib/pipeline";
import { cleanTitle } from "@/lib/prompts";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string; pageId: string }> };

interface Body {
  prompt?: unknown;
  marks?: unknown;
  artist?: unknown;
  panels?: unknown;
  cover?: { title?: unknown; blurb?: unknown; concept?: unknown };
  back?: unknown;
  uploads?: unknown;
}

/**
 * Draw one sheet again. With nothing in the body it is a new take on the same
 * page; otherwise it carries what to change: new words for its panels (or the
 * cover), a note with marks pointing at something, photos to build it around.
 */
export async function POST(request: Request, { params }: Context) {
  try {
    const { id, pageId } = await params;
    const refused = await lockedOut(request, id);
    if (refused) return refused;
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Body;
    const edit: PageEdit = {
      prompt: typeof body.prompt === "string" ? body.prompt.trim().slice(0, 1000) : "",
      marks: cleanMarks(body.marks),
      uploads: readUploads(body.uploads),
    };
    if (body.panels !== undefined) {
      const panels = cleanPanels(body.panels);
      if (!panels) return NextResponse.json({ error: "A page needs at least one panel that says what is drawn." }, { status: 400 });
      edit.panels = panels;
    }
    if (body.cover && typeof body.cover === "object") {
      edit.cover = {
        title: cleanTitle(body.cover.title),
        blurb: typeof body.cover.blurb === "string" ? cleanLine(body.cover.blurb, 80) : undefined,
        concept: cleanLine(body.cover.concept, 600) || undefined,
      };
    }
    if (typeof body.back === "string") edit.back = cleanLine(body.back, 600);
    // Anyone may redraw with either house's model; only the admin may name any other.
    const house = publicArtist(body.artist);
    if (house) edit.artist = house;
    else if (typeof body.artist === "string" && MODEL_ID.test(body.artist) && (await isAdmin(request))) edit.artist = body.artist;

    const { comic, token } = await editPage(id, pageId, selfOrigin(request), edit);
    after(() => runJob(id, token));
    return NextResponse.json({ comic: { ...comic, script: undefined, canRedraw: true } });
  } catch (error) {
    return fail(error, 400);
  }
}

/** Take one story page out of the comic. */
export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id, pageId } = await params;
    const refused = await lockedOut(request, id);
    if (refused) return refused;
    const comic = await removePage(id, pageId);
    return NextResponse.json({ comic: { ...comic, script: undefined, canRedraw: !!comic.script } });
  } catch (error) {
    return fail(error, 400);
  }
}
