import { connection, NextResponse } from "next/server";
import { runAutomationCycle } from "@/lib/automation";
import { readStore } from "@/lib/store";

export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  // Official Vercel Cron invocations include this header.
  if (request.headers.get("x-vercel-cron") === "1") return true;
  if (!secret) return true; // local / open cron when no secret configured
  const auth = request.headers.get("authorization");
  const token = new URL(request.url).searchParams.get("secret");
  return auth === `Bearer ${secret}` || token === secret;
}

export async function GET(request: Request) {
  await connection();

  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const before = await readStore();
  const force = new URL(request.url).searchParams.get("force");
  if (!before.settings.continuousEnabled && !force) {
    return NextResponse.json({
      skipped: true,
      reason: "continuousEnabled is off — enable Keep automation running in Settings",
    });
  }

  const result = await runAutomationCycle();
  return NextResponse.json({ ok: true, result });
}

export async function POST(request: Request) {
  return GET(request);
}
