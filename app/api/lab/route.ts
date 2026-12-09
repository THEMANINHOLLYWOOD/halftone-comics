import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/admin";
import { fail } from "@/lib/http";
import { LimitError, settleRun, takeRun, triesLeft, visitorOf } from "@/lib/lab/limits";
import { estimate, labModel, labTool } from "@/lib/lab/models";
import { OpenAIError } from "@/lib/lab/openai";
import { InputError, runLab, type RunInput } from "@/lib/lab/run";

export const maxDuration = 300;

/** How many free tries this visitor has left today. */
export async function GET(request: NextRequest) {
  try {
    const admin = await isAdmin(request);
    return NextResponse.json({ left: await triesLeft(visitorOf(request), admin), admin }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}

/** One playground run. Counts against today's allowance before it starts. */
export async function POST(request: NextRequest) {
  let input: RunInput;
  try {
    input = (await request.json()) as RunInput;
  } catch {
    return NextResponse.json({ error: "That was too big to send. Try a smaller picture or a shorter clip." }, { status: 413 });
  }
  const model = labModel(input.model);
  const tool = labTool(input.tool);
  input.model = model.key;
  input.tool = tool.key;
  const est = estimate(model.key, tool.key) * (input.hd ? 1.6 : 1);
  const admin = await isAdmin(request);
  try {
    await takeRun(visitorOf(request), est, admin);
  } catch (error) {
    if (error instanceof LimitError) return NextResponse.json({ error: error.message, limit: true }, { status: 429 });
    return fail(error);
  }
  try {
    const result = await runLab(input, request.signal);
    void settleRun(est, result.usd);
    return NextResponse.json({ ...result, model: model.id });
  } catch (error) {
    void settleRun(est, 0);
    if (error instanceof InputError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof OpenAIError) {
      const blocked = /safety|moderation|policy/i.test(error.message);
      return NextResponse.json({ error: blocked ? "OpenAI turned that one down. Try other words." : `OpenAI: ${error.message}` }, { status: error.status >= 500 ? 502 : 400 });
    }
    return fail(error, 502);
  }
}
