import { connection, NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { getComic } from "@/lib/library";

type Context = { params: Promise<{ id: string }> };

/** The comic's words, for the editor: every panel's balloons, captions and what is drawn. */
export async function GET(_request: Request, { params }: Context) {
  // Always fresh: the words change whenever someone edits a page.
  await connection();
  try {
    const { id } = await params;
    const comic = await getComic(id);
    return NextResponse.json({ script: comic.script ?? null });
  } catch (error) {
    return fail(error);
  }
}
