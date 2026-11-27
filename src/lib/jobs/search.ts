import type { JobListing, UserProfile } from "../types";
import { fetchLiveJobs } from "./providers";
import { DEMO_JOBS } from "../seed";

const NEW_GRAD_RE =
  /new\s*grad|entry[\s-]*level|junior|associate|early\s*career|university|campus|graduating|0[\s-]*2\s*years|intern|newgraduate|college\s*hire/i;

const SENIOR_RE = /senior|staff|principal|director|manager|lead\b|architect|ii\b|iii\b/i;

function scoreJob(job: JobListing, profile: UserProfile): number {
  let score = 40;
  const hay = `${job.title} ${job.description} ${job.requirements.join(" ")}`.toLowerCase();

  for (const title of profile.preferredTitles) {
    const t = title.toLowerCase();
    if (!t) continue;
    if (job.title.toLowerCase().includes(t)) score += 18;
    else if (hay.includes(t.replace(" engineer", "").trim())) score += 8;
  }

  const skillHits = profile.skills.filter((skill) =>
    hay.includes(skill.toLowerCase())
  ).length;
  score += Math.min(24, skillHits * 3);

  if (profile.preferNewGrad) {
    if (NEW_GRAD_RE.test(hay) || NEW_GRAD_RE.test(job.title)) score += 20;
    if (SENIOR_RE.test(job.title) && !NEW_GRAD_RE.test(job.title)) score -= 18;
  }

  if (profile.remoteOnly && !job.remote) score -= 25;
  if (job.remote) score += 4;

  if (
    profile.preferredLocations.some(
      (loc) =>
        job.location.toLowerCase().includes(loc.toLowerCase()) ||
        (loc.toLowerCase() === "remote" && job.remote)
    )
  ) {
    score += 5;
  }

  // Freshness bump
  const posted = Date.parse(job.postedAt);
  if (!Number.isNaN(posted)) {
    const days = (Date.now() - posted) / (1000 * 60 * 60 * 24);
    if (days <= 7) score += 6;
    else if (days <= 21) score += 3;
  }

  return Math.max(0, Math.min(99, Math.round(score)));
}

export async function searchJobs(
  profile: UserProfile,
  options?: { query?: string; minScore?: number; allowDemoFallback?: boolean }
): Promise<JobListing[]> {
  const query = options?.query?.trim() ?? "";
  const minScore = options?.minScore ?? 0;
  const preferNewGrad = profile.preferNewGrad !== false;

  let listings: JobListing[] = [];
  try {
    listings = await fetchLiveJobs({
      preferredTitles: profile.preferredTitles,
      preferNewGrad,
      query: query || undefined,
    });
  } catch (error) {
    console.error("Live job search failed", error);
  }

  if (!listings.length && options?.allowDemoFallback !== false) {
    listings = DEMO_JOBS.map((job) => ({ ...job }));
  }

  return listings
    .map((job) => ({
      ...job,
      matchScore: scoreJob(job, profile),
    }))
    .filter((job) => {
      if (job.matchScore < minScore) return false;
      if (!query) {
        if (!preferNewGrad) return true;
        // Soft filter: keep strong matches even without new-grad keywords
        if (job.matchScore >= 70) return true;
        const hay = `${job.title} ${job.description}`;
        return NEW_GRAD_RE.test(hay) || !SENIOR_RE.test(job.title);
      }
      const hay = `${job.title} ${job.company} ${job.location} ${job.description}`.toLowerCase();
      return query
        .toLowerCase()
        .split(/\s+or\s+|\s+/)
        .filter((part) => part.length > 2 && part !== "or")
        .some((part) => hay.includes(part.replace(/"/g, "")));
    })
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 40);
}
