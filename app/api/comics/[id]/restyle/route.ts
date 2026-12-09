import { after, NextResponse } from "next/server";
import { copyComic } from "@/lib/duplicate";
import { fail, selfOrigin } from "@/lib/http";
import { issueMakerKey } from "@/lib/maker";
import { restyleComic, runJob } from "@/lib/pipeline";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/**
 * The same story drawn again in another style, as a new comic: the original is
 * copied first and only read, so nothing anyone made is drawn over.
 */
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { style?: unknown };
    const style = typeof body.style === "string" ? body.style.slice(0, 60) : "";
    if (!style) return NextResponse.json({ error: "Pick a style to draw it in." }, { status: 400 });
    const copy = await copyComic(id);
    const maker = await issueMakerKey(copy.id);
    const { comic, token } = await restyleComic(copy.id, selfOrigin(request), style);
    after(() => runJob(comic.id, token));
    return NextResponse.json({ comic: { ...comic, script: undefined, canRedraw: true }, maker });
  } catch (error) {
    return fail(error, 400);
  }
}
