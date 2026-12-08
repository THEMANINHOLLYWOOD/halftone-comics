import { after, NextResponse } from "next/server";
import { apiKey } from "@/lib/gemini";
import { fail, selfOrigin } from "@/lib/http";
import { lockedOut } from "@/lib/maker";
import { readMaterial } from "@/lib/material";
import { extendComic, runJob } from "@/lib/pipeline";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

/**
 * Add pages to a finished comic. With photos, links or a few words they are
 * written from those; with nothing, the story simply carries on.
 */
export async function POST(request: Request, { params }: Context) {
  try {
    if (!apiKey()) {
      return NextResponse.json({ error: "This server cannot write scripts right now." }, { status: 400 });
    }
    const { id } = await params;
    const refused = await lockedOut(request, id);
    if (refused) return refused;
    const material = readMaterial(await request.json().catch(() => ({})));
    const { comic, token } = await extendComic(id, material, selfOrigin(request));
    after(() => runJob(id, token));
    return NextResponse.json({ comic: { ...comic, script: undefined, canRedraw: true } });
  } catch (error) {
    return fail(error, 400);
  }
}
