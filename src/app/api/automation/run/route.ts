import { NextResponse } from "next/server";
import { runAutomationCycle } from "@/lib/automation";
import type { AutomationSettings } from "@/lib/types";

export async function POST(request: Request) {
  let overrides: Partial<AutomationSettings> = {};
  try {
    overrides = (await request.json()) as Partial<AutomationSettings>;
  } catch {
    overrides = {};
  }

  const result = await runAutomationCycle(overrides);
  return NextResponse.json(result);
}
