import { NextResponse } from "next/server";
import { readStore } from "@/lib/store";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const data = await readStore();
  const application = data.applications.find((a) => a.id === id);
  if (!application) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const emails = data.emails.filter((e) => e.applicationId === id);
  return NextResponse.json({ application, emails });
}
