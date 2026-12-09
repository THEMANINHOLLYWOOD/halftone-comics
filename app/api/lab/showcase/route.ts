import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { readExamples } from "@/lib/lab/examples";
import { feed } from "@/lib/lab/techniques";

/** Examples for the breakdown pages and the techniques feed. Reading only: nothing is made here. */
export async function GET() {
  try {
    const [examples, techniques] = await Promise.all([readExamples(), feed()]);
    return NextResponse.json({ examples, techniques }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=600" } });
  } catch (error) {
    return fail(error);
  }
}
