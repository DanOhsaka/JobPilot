import type { JobListing, UserProfile } from "../types";
import { fetchLiveJobs } from "./providers";
import { DEMO_JOBS } from "../seed";
import {
  jobMatchesEmploymentType,
  jobMatchesUsLocation,
  jobMatchesWorkMode,
  resolvePreferredTitles,
  resolveRequireFullTime,
  resolveUsOnly,
  resolveWorkModes,
  scoreJobMatchPercent,
  titleMatchesPreferred,
} from "./match";

const NEW_GRAD_RE =
  /new\s*grad|entry[\s-]*level|junior|associate|early\s*career|university|campus|graduating|0[\s-]*2\s*years|intern|newgraduate|college\s*hire/i;

const SENIOR_RE = /senior|staff|principal|director|manager|lead\b|architect|ii\b|iii\b/i;

export async function searchJobs(
  profile: UserProfile,
  options?: { query?: string; minScore?: number; allowDemoFallback?: boolean }
): Promise<JobListing[]> {
  const query = options?.query?.trim() ?? "";
  const minScore = options?.minScore ?? 0;
  const preferNewGrad = profile.preferNewGrad !== false;
  const preferredTitles = resolvePreferredTitles(profile);
  const workModes = resolveWorkModes(profile);
  const requireFullTime = resolveRequireFullTime(profile);
  const usOnly = resolveUsOnly(profile);

  let listings: JobListing[] = [];
  try {
    listings = await fetchLiveJobs({
      preferredTitles,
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
      matchScore: scoreJobMatchPercent(job, profile),
    }))
    .filter((job) => {
      // Always require SE-family / preferred title relevance — drop Office Assistant etc.
      if (!titleMatchesPreferred(job.title, preferredTitles)) return false;
      if (!jobMatchesWorkMode(job, workModes)) return false;
      if (!jobMatchesEmploymentType(job, requireFullTime)) return false;
      if (!jobMatchesUsLocation(job, usOnly)) return false;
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
