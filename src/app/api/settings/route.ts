import { NextResponse } from "next/server";
import { readStore, updateStore } from "@/lib/store";
import type { AutomationSettings, UserProfile } from "@/lib/types";

export async function GET() {
  const data = await readStore();
  return NextResponse.json({
    settings: data.settings,
    profile: data.profile,
    lastAutomationRun: data.lastAutomationRun ?? null,
  });
}

export async function PUT(request: Request) {
  const body = (await request.json()) as {
    settings?: Partial<AutomationSettings>;
    profile?: Partial<UserProfile>;
  };

  const data = await updateStore((store) => {
    if (body.settings) store.settings = { ...store.settings, ...body.settings };
    if (body.profile) store.profile = { ...store.profile, ...body.profile };
    return store;
  });

  return NextResponse.json({
    settings: data.settings,
    profile: data.profile,
  });
}
