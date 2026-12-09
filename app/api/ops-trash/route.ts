// One-off, preview only, never merged: takes the comic Andres asked about off
// the shelf with the app's own trashComic (keeps a copy in trash/, sheets stay).
import { connection, NextResponse } from "next/server";
import { getComic, trashComic } from "@/lib/library";

const ID = "20261208-crazy-blackout-wednesday-in-one-lo-dkf7";

export async function GET() {
  await connection();
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "preview only" }, { status: 403 });
  try {
    const comic = await getComic(ID);
    if (comic.issue !== 10 || !/blackout wednesday/i.test(comic.title)) {
      return NextResponse.json({ error: "not the expected comic", title: comic.title, issue: comic.issue }, { status: 409 });
    }
    await trashComic(ID);
    return NextResponse.json({ ok: true, removed: ID, title: comic.title, issue: comic.issue });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
