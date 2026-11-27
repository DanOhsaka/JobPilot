import { NextResponse } from "next/server";
import { createDefaultData } from "@/lib/seed";
import { writeStore } from "@/lib/store";

export async function POST() {
  const data = await writeStore(createDefaultData());
  return NextResponse.json({ ok: true, data });
}
