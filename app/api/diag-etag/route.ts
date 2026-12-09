// Temporary, preview only: compares the etag Blob's get() reports for the
// shelf list with the one head() reports. Reads only; never merged.
import { get, head } from "@vercel/blob";
import { connection, NextResponse } from "next/server";

export async function GET() {
  await connection();
  const p = "comics/index.json";
  const out: Record<string, unknown> = {};
  try {
    const h = await head(p);
    out.head = { etag: h.etag, size: h.size, uploadedAt: h.uploadedAt };
  } catch (e) { out.headError = String(e); }
  for (const useCache of [false, true]) {
    try {
      const g = await get(p, { access: "private", useCache });
      if (g) {
        const size = g.stream ? (await new Response(g.stream).arrayBuffer()).byteLength : null;
        out[`get_useCache_${useCache}`] = {
          status: g.statusCode, etag: g.blob.etag, bytes: size,
          contentEncoding: g.headers.get("content-encoding"),
          cacheControl: g.headers.get("cache-control"),
          age: g.headers.get("age"), xVercelCache: g.headers.get("x-vercel-cache"),
        };
      } else out[`get_useCache_${useCache}`] = null;
    } catch (e) { out[`getError_${useCache}`] = String(e); }
  }
  try {
    const h2 = await head(p);
    out.head2 = { etag: h2.etag };
  } catch (e) { out.head2Error = String(e); }
  return NextResponse.json(out);
}
