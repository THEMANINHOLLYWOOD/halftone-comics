import type { NextRequest } from "next/server";
import { fail } from "@/lib/http";
import { NotFoundError } from "@/lib/library";
import { readBytes } from "@/lib/storage";

type Context = { params: Promise<{ path: string[] }> };

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
};

/**
 * Serves what the playground made. Every file gets a new name, so the CDN
 * keeps it for good. SVGs are made by a model, so they are served with a
 * policy that stops any script or outside request inside them.
 */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const parts = (await params).path;
    const file = parts.join("/");
    const ext = file.split(".").pop()?.toLowerCase() ?? "";
    const type = TYPES[ext];
    if (parts[0] !== "lab" || !["out", "examples", "techniques"].includes(parts[1] ?? "") || !type || file.includes("..")) {
      throw new NotFoundError(`Unknown file: ${file}`);
    }
    const data = await readBytes(file);
    if (!data) throw new NotFoundError(`Unknown file: ${file}`);
    const headers = new Headers({
      "content-type": type,
      "cache-control": "public, max-age=31536000, s-maxage=31536000, immutable",
      "x-content-type-options": "nosniff",
    });
    if (ext === "svg") headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox");
    const download = request.nextUrl.searchParams.get("download");
    if (download) {
      const name = download.replace(/[^\w .()-]+/g, "").trim() || "playground";
      headers.set("content-disposition", `attachment; filename="${name}.${ext}"`);
    }
    return new Response(new Uint8Array(data), { headers });
  } catch (error) {
    return fail(error);
  }
}
