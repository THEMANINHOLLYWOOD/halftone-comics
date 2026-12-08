import type { NextRequest } from "next/server";
import { byteRange } from "@/lib/film";
import { comicFilm } from "@/lib/film-make";
import { fail } from "@/lib/http";
import { getComic, NotFoundError } from "@/lib/library";

export const maxDuration = 180;

type Context = { params: Promise<{ id: string }> };

/**
 * A comic's own looping share film (see lib/film.ts): made the first time it
 * is asked for, then served from storage. The address carries the film's
 * version (`?v=`), so what the CDN keeps is never out of date. Players ask for
 * a film in parts, so parts are answered too.
 */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    const comic = await getComic(id);
    const film = await comicFilm(comic);
    if (!film) throw new NotFoundError("This comic has no film yet.");

    const headers = new Headers({
      "content-type": "video/mp4",
      "accept-ranges": "bytes",
      "cache-control": "public, max-age=86400, s-maxage=31536000",
    });
    if (request.nextUrl.searchParams.has("download")) {
      const name = comic.title.replace(/[^\w .()-]+/g, "").trim() || "comic";
      headers.set("content-disposition", `attachment; filename="${name}.mp4"`);
    }
    const part = byteRange(request.headers.get("range"), film.length);
    if (part === "bad") {
      headers.set("content-range", `bytes */${film.length}`);
      return new Response(null, { status: 416, headers });
    }
    if (part) {
      headers.set("content-range", `bytes ${part.start}-${part.end}/${film.length}`);
      headers.set("content-length", String(part.end - part.start + 1));
      return new Response(new Uint8Array(film.subarray(part.start, part.end + 1)), { status: 206, headers });
    }
    headers.set("content-length", String(film.length));
    return new Response(new Uint8Array(film), { headers });
  } catch (error) {
    return fail(error);
  }
}
