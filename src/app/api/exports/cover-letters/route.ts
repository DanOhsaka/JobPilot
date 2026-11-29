import { NextResponse } from "next/server";
import { buildArtifactsCsvExport } from "@/lib/artifacts";
import { readStore } from "@/lib/store";

/** CSV download of cover letters + tailored resumes (store-backed on Vercel). */
export async function GET() {
  const data = await readStore();
  const csv = await buildArtifactsCsvExport(data);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="applications-artifacts-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
