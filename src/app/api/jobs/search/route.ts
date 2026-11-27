import { NextResponse } from "next/server";
import { searchJobs } from "@/lib/jobs/search";
import { updateStore } from "@/lib/store";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") ?? undefined;
  const minScore = Number(searchParams.get("minScore") ?? "0");

  const data = await updateStore((store) => {
    store.jobs = searchJobs(store.profile, { query, minScore });
    return store;
  });

  return NextResponse.json({ jobs: data.jobs });
}
