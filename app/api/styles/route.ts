import { connection, NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { createStyle, listStyles } from "@/lib/styles";

export const maxDuration = 60;

/** Everyone's styles, newest first. */
export async function GET() {
  // Always fresh: a style made a moment ago should be there.
  await connection();
  try {
    return NextResponse.json({ styles: await listStyles() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return fail(error, 500);
  }
}

/** Make a style from a few words; it is shared with everyone at once. */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { name?: unknown; look?: unknown; by?: unknown };
    const look = typeof body.look === "string" ? body.look : "";
    if (look.trim().length < 3) return NextResponse.json({ error: "Describe the look in a few words." }, { status: 400 });
    const style = await createStyle({
      look,
      name: typeof body.name === "string" ? body.name : undefined,
      by: typeof body.by === "string" ? body.by : undefined,
    });
    return NextResponse.json({ style });
  } catch (error) {
    return fail(error, 400);
  }
}
