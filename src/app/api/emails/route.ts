import { NextResponse } from "next/server";
import { readStore } from "@/lib/store";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const needsResponse = searchParams.get("needsResponse");
  const data = await readStore();
  let emails = data.emails;
  if (needsResponse === "true") {
    emails = emails.filter((e) => e.needsResponse && !e.responded);
  }
  return NextResponse.json({ emails });
}
