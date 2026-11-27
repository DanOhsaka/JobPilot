import { NextResponse } from "next/server";
import { createDefaultData } from "@/lib/seed";
import { writeStore } from "@/lib/store";

export async function POST() {
  // Keep seed savedAt at epoch so clients can tell demo data from a real save.
  const data = await writeStore(createDefaultData(), { preserveSavedAt: true });
  return NextResponse.json({ ok: true, data });
}
