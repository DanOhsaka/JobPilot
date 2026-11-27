import { NextResponse } from "next/server";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const data = await readStore();
    return NextResponse.json(data);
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
