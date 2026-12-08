import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { getComic, updateComic } from "@/lib/library";
import { ownsComic } from "@/lib/maker";

type Context = { params: Promise<{ id: string }> };

/**
 * Lock or unlock a comic. Only its maker may (the device that made it holds
 * its key), or the admin. Locked, everyone can still read it and change a
 * copy of their own; this one changes only for its maker.
 */
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const comic = await getComic(id);
    if (comic.collection !== "new") return NextResponse.json({ error: "This comic cannot be locked." }, { status: 400 });
    if (!(await ownsComic(request, id))) {
      return NextResponse.json({ error: "Only the person who made this comic can lock or unlock it." }, { status: 403 });
    }
    const body = ((await request.json().catch(() => ({}))) ?? {}) as { locked?: unknown };
    const locked = body.locked !== false;
    const updated = await updateComic(id, (c) => {
      if (locked) c.locked = true;
      else delete c.locked;
    });
    return NextResponse.json({ comic: { ...updated, script: undefined, canRedraw: !!updated.script } });
  } catch (error) {
    return fail(error, 400);
  }
}
