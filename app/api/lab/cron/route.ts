import { NextResponse, type NextRequest } from "next/server";
import { fail } from "@/lib/http";
import { warmExamples } from "@/lib/lab/examples";
import { discover } from "@/lib/lab/techniques";

export const maxDuration = 300;

/**
 * The daily job (vercel.json): first makes any missing showcase examples,
 * then looks for new Nano Banana 3 techniques. Only Vercel's cron, which
 * sends CRON_SECRET, may run it. Spending is capped every run.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  try {
    const untilMs = Date.now() + 280_000;
    const only = request.nextUrl.searchParams.get("only")?.split(",").filter(Boolean);
    const examples = await warmExamples({ budgetUsd: Number(process.env.LAB_WARM_USD || 2), untilMs, only });
    const skipFind = request.nextUrl.searchParams.get("find") === "0" || examples.left > 0;
    const found = skipFind ? null : await discover({ untilMs, maxNew: 3, budgetUsd: 0.5 });
    return NextResponse.json({ examples, found }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}
