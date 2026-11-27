import { DEMO_JOBS } from "../seed";
import type { JobListing, UserProfile } from "../types";

function scoreJob(job: JobListing, profile: UserProfile): number {
  let score = job.matchScore;

  const titleHit = profile.preferredTitles.some((t) =>
    job.title.toLowerCase().includes(t.toLowerCase().replace(" engineer", "").trim()) ||
    t.toLowerCase().includes(job.title.toLowerCase().split(" ")[0] ?? "")
  );
  if (titleHit) score += 4;

  const skillHits = job.requirements.filter((req) =>
    profile.skills.some((s) => s.toLowerCase() === req.toLowerCase())
  ).length;
  score += skillHits * 2;

  if (profile.remoteOnly && !job.remote) score -= 25;
  if (
    profile.preferredLocations.some(
      (loc) =>
        job.location.toLowerCase().includes(loc.toLowerCase()) ||
        (loc.toLowerCase() === "remote" && job.remote)
    )
  ) {
    score += 3;
  }

  return Math.max(0, Math.min(99, score));
}

export function searchJobs(
  profile: UserProfile,
  options?: { query?: string; minScore?: number }
): JobListing[] {
  const query = options?.query?.trim().toLowerCase() ?? "";
  const minScore = options?.minScore ?? 0;

  return DEMO_JOBS.map((job) => ({
    ...job,
    matchScore: scoreJob(job, profile),
  }))
    .filter((job) => {
      if (job.matchScore < minScore) return false;
      if (!query) return true;
      const hay = `${job.title} ${job.company} ${job.location} ${job.description}`.toLowerCase();
      return hay.includes(query);
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}
