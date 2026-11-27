import { connection } from "next/server";
import { NextResponse } from "next/server";
import { readStore } from "@/lib/store";

export async function GET() {
  await connection();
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
