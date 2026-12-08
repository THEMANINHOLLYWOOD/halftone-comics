import { NextResponse } from "next/server";
import { copyComic } from "@/lib/duplicate";
import { fail } from "@/lib/http";
import { issueMakerKey } from "@/lib/maker";

export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

/**
 * Make a copy of a comic: a comic of its own, for whoever asked. They are its
 * maker (the key comes back once, here), and nothing they do to it reaches
 * the comic it was copied from.
 */
export async function POST(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const comic = await copyComic(id);
    const maker = await issueMakerKey(comic.id);
    return NextResponse.json({ comic: { ...comic, script: undefined, canRedraw: true }, maker });
  } catch (error) {
    return fail(error, 400);
  }
}
