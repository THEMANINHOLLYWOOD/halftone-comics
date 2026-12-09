// Temporary, preview only, never merged: lists the share films already in storage. Reads only.
import { list } from "@vercel/blob";
import { connection, NextResponse } from "next/server";

export async function GET() {
  await connection();
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "preview only" }, { status: 403 });
  const found: { pathname: string; size: number; uploadedAt: Date }[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: "comics/", cursor, limit: 1000 });
    for (const b of page.blobs) if (/\.mp4$|film\.json$/.test(b.pathname)) found.push({ pathname: b.pathname, size: b.size, uploadedAt: b.uploadedAt });
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return NextResponse.json({ count: found.length, found });
}
