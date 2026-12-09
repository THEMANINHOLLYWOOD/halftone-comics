import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { estimateFromRecord, readCosts, summarize, type ComicCost } from "@/lib/costs";
import { fail } from "@/lib/http";
import { isClassic, listComics } from "@/lib/library";

export const maxDuration = 60;

/**
 * What every comic on the shelf cost to make, for the admin only. Comics made
 * since costs were counted show what was logged; older ones an estimate
 * from their record, marked as such.
 */
export async function GET(request: Request) {
  try {
    if (!(await isAdmin(request))) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const comics = (await listComics()).filter((c) => !isClassic(c.id));
    const rows: ComicCost[] = await Promise.all(
      comics.map(async (comic) => {
        const logged = await readCosts(comic.id);
        return logged?.length ? summarize(comic, logged, "logged") : summarize(comic, estimateFromRecord(comic), "estimated");
      }),
    );
    const total = rows.reduce((sum, r) => sum + r.usd, 0);
    const images = rows.reduce((sum, r) => sum + r.images, 0);
    const imagesUsd = rows.reduce((sum, r) => sum + r.imagesUsd, 0);
    const sheets = rows.reduce((sum, r) => sum + r.sheets, 0);
    return NextResponse.json(
      {
        rows,
        totals: {
          comics: rows.length,
          usd: total,
          perComic: rows.length ? total / rows.length : 0,
          perImage: images ? imagesUsd / images : 0,
          perPage: sheets ? total / sheets : 0,
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
