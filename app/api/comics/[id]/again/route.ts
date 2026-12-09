import { after, NextResponse } from "next/server";
import { apiKey } from "@/lib/gemini";
import { fail, selfOrigin } from "@/lib/http";
import { issueMakerKey } from "@/lib/maker";
import { againComic, runJob } from "@/lib/pipeline";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/** A new comic from the same material with a completely different story, in the same style or another. */
export async function POST(request: Request, { params }: Context) {
  try {
    if (!apiKey()) return NextResponse.json({ error: "This server has no GEMINI_API_KEY, so it cannot draw." }, { status: 400 });
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { style?: unknown; note?: unknown };
    const { comic, token } = await againComic(id, selfOrigin(request), {
      styleId: typeof body.style === "string" && body.style ? body.style.slice(0, 60) : undefined,
      note: typeof body.note === "string" ? body.note : undefined,
    });
    after(() => runJob(comic.id, token));
    const maker = await issueMakerKey(comic.id);
    return NextResponse.json({ comic, maker });
  } catch (error) {
    return fail(error, 400);
  }
}
