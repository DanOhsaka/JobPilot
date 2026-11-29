import { connection, NextResponse } from "next/server";
import { searchJobs } from "@/lib/jobs/search";
import { updateStore } from "@/lib/store";

/** Parallel multi-board search needs headroom on Vercel. */
export const maxDuration = 60;

export async function GET(request: Request) {
  await connection();
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") ?? undefined;
  const minScore = Number(searchParams.get("minScore") ?? "0");

  let stats = {
    sourcesAttempted: 0,
    sourcesSucceeded: 0,
    sourceNames: [] as string[],
    rawCount: 0,
    afterFilters: 0,
    usedDemoFallback: false,
  };

  const data = await updateStore(async (store) => {
    const result = await searchJobs(store.profile, {
      query,
      minScore,
      allowDemoFallback: store.settings.demoMode,
    });
    store.jobs = result.jobs;
    stats = result.stats;
    return store;
  });

  return NextResponse.json({ jobs: data.jobs, stats });
}
