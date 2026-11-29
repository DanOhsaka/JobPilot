import { NextResponse } from "next/server";
import { respondToEmail } from "@/lib/automation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  let body: { send?: boolean; customBody?: string } = {};
  try {
    body = (await request.json()) as { send?: boolean; customBody?: string };
  } catch {
    body = {};
  }

  try {
    const email = await respondToEmail(id, body);
    if (!email) {
      return NextResponse.json({ error: "Email not found" }, { status: 404 });
    }
    return NextResponse.json({ email });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to send reply";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
