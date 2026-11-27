import { NextResponse } from "next/server";
import { readStore, updateStore } from "@/lib/store";
import type { ApplicationStatus } from "@/lib/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status") as ApplicationStatus | null;
  const data = await readStore();
  const applications = status
    ? data.applications.filter((a) => a.status === status)
    : data.applications;
  return NextResponse.json({ applications });
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as {
    id: string;
    status?: ApplicationStatus;
    notes?: string;
  };

  const data = await updateStore((store) => {
    const app = store.applications.find((a) => a.id === body.id);
    if (!app) return store;
    if (body.status) {
      app.status = body.status;
      app.timeline.push({
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        type: "status_update",
        message: `Status updated to ${body.status}`,
      });
    }
    if (typeof body.notes === "string") app.notes = body.notes;
    app.updatedAt = new Date().toISOString();
    return store;
  });

  const application = data.applications.find((a) => a.id === body.id);
  if (!application) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }
  return NextResponse.json({ application });
}
