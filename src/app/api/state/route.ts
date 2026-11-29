import { connection } from "next/server";
import { NextResponse } from "next/server";
import { mergeAppData } from "@/lib/merge-state";
import { readStore, storeBackendInfo, writeStore } from "@/lib/store";
import type { AppData } from "@/lib/types";

export async function GET() {
  await connection();
  try {
    const data = await readStore();
    return NextResponse.json({
      ...data,
      _persistence: storeBackendInfo(),
    });
  } catch (error) {
    console.error("GET /api/state failed", error);
    return NextResponse.json(
      {
        error: "Failed to load state",
        detail: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

/** Full-state restore from the browser localStorage cache after a cold start. */
export async function PUT(request: Request) {
  await connection();
  try {
    const body = (await request.json()) as AppData;
    if (!body?.profile || !body?.settings) {
      return NextResponse.json(
        { error: "Invalid AppData payload" },
        { status: 400 }
      );
    }

    const incoming: AppData = {
      profile: body.profile,
      settings: body.settings,
      jobs: Array.isArray(body.jobs) ? body.jobs : [],
      applications: Array.isArray(body.applications) ? body.applications : [],
      emails: Array.isArray(body.emails) ? body.emails : [],
      notifications: Array.isArray(body.notifications) ? body.notifications : [],
      artifacts: Array.isArray(body.artifacts) ? body.artifacts : [],
      lastAutomationRun: body.lastAutomationRun,
      nextScheduledRun: body.nextScheduledRun,
      applicationsDayKey: body.applicationsDayKey,
      applicationsToday: body.applicationsToday ?? 0,
      savedAt: body.savedAt,
    };

    // Union with current store so an older browser cache cannot wipe apps that
    // a concurrent automation instance already wrote (Wrapbook vs Vultr bug).
    const current = await readStore();
    const merged = mergeAppData(current, incoming);
    const data = await writeStore(merged);
    return NextResponse.json(data);
  } catch (error) {
    console.error("PUT /api/state failed", error);
    return NextResponse.json(
      {
        error: "Failed to restore state",
        detail: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
