import { NextResponse } from "next/server";
import type { MixPicks } from "@/lib/copy";
import { mixComics } from "@/lib/duplicate";
import { fail } from "@/lib/http";
import { issueMakerKey } from "@/lib/maker";

export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

/**
 * Put together a mix of two versions of one comic: this one as the base, with
 * the pages picked from its twin (`with`). A comic of its own for whoever
 * asked, like a copy; nothing is drawn, so it costs nothing.
 */
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { with?: unknown; picks?: unknown };
    if (typeof body.with !== "string" || !body.with) throw new Error("Say which version to mix with.");
    const raw = body.picks && typeof body.picks === "object" ? (body.picks as Record<string, unknown>) : {};
    const picks: MixPicks = {};
    for (const [pageId, side] of Object.entries(raw).slice(0, 40)) {
      if (/^[a-z0-9-]{1,24}$/.test(pageId) && (side === "a" || side === "b")) picks[pageId] = side;
    }
    const comic = await mixComics(id, body.with, picks);
    const maker = await issueMakerKey(comic.id);
    return NextResponse.json({ comic: { ...comic, script: undefined, canRedraw: true }, maker });
  } catch (error) {
    return fail(error, 400);
  }
}
