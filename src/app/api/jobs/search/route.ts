import { connection, NextResponse } from "next/server";
import { searchJobs } from "@/lib/jobs/search";
import { updateStore } from "@/lib/store";

export async function GET(request: Request) {
  await connection();
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") ?? undefined;
  const minScore = Number(searchParams.get("minScore") ?? "0");

  const data = await updateStore(async (store) => {
    store.jobs = await searchJobs(store.profile, {
      query,
      minScore,
      allowDemoFallback: store.settings.demoMode,
    });
    return store;
  });

  return NextResponse.json({ jobs: data.jobs });
}
