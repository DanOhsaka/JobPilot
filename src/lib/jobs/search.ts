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
  /new\s*grad|entry[\s-]*level|junior|associate|early\s*career|university|campus|graduating|0[\s-]*2\s*years|\bintern(?:ship)?\b|newgraduate|college\s*hire/i;

const SENIOR_RE = /senior|staff|principal|director|manager|lead\b|architect|ii\b|iii\b/i;

export type SearchFunnel = {
  fetched: number;
  skippedTitle: number;
  skippedWorkMode: number;
  skippedEmployment: number;
  skippedNonUs: number;
  skippedLowMatch: number;
  skippedNewGradSoft: number;
  kept: number;
};

export type SearchJobsResult = {
  jobs: JobListing[];
  funnel: SearchFunnel;
};

function emptyFunnel(): SearchFunnel {
  return {
    fetched: 0,
    skippedTitle: 0,
    skippedWorkMode: 0,
    skippedEmployment: 0,
    skippedNonUs: 0,
    skippedLowMatch: 0,
    skippedNewGradSoft: 0,
    kept: 0,
  };
}

export async function searchJobsDetailed(
  profile: UserProfile,
  options?: { query?: string; minScore?: number; allowDemoFallback?: boolean }
): Promise<SearchJobsResult> {
  const query = options?.query?.trim() ?? "";
  const minScore = options?.minScore ?? 0;
  const preferNewGrad = profile.preferNewGrad !== false;
  const preferredTitles = resolvePreferredTitles(profile);
  const workModes = resolveWorkModes(profile);
  const requireFullTime = resolveRequireFullTime(profile);
  const usOnly = resolveUsOnly(profile);
  const funnel = emptyFunnel();

  let listings: JobListing[] = [];
  try {
    listings = await fetchLiveJobs({
      preferredTitles,
      preferNewGrad,
      query: query || undefined,
      usOnly,
    });
  } catch (error) {
    console.error("Live job search failed", error);
  }

  if (!listings.length && options?.allowDemoFallback !== false) {
    listings = DEMO_JOBS.map((job) => ({ ...job }));
  }

  funnel.fetched = listings.length;

  const kept: JobListing[] = [];
  for (const raw of listings) {
    const job = {
      ...raw,
      matchScore: scoreJobMatchPercent(raw, profile),
    };

    if (!titleMatchesPreferred(job.title, preferredTitles)) {
      funnel.skippedTitle += 1;
      continue;
    }
    if (!jobMatchesWorkMode(job, workModes)) {
      funnel.skippedWorkMode += 1;
      continue;
    }
    if (!jobMatchesEmploymentType(job, requireFullTime)) {
      funnel.skippedEmployment += 1;
      continue;
    }
    if (!jobMatchesUsLocation(job, usOnly)) {
      funnel.skippedNonUs += 1;
      continue;
    }
    if (job.matchScore < minScore) {
      funnel.skippedLowMatch += 1;
      continue;
    }

    if (!query) {
      if (preferNewGrad) {
        const hay = `${job.title} ${job.description}`;
        const passesSoft =
          job.matchScore >= 70 ||
          NEW_GRAD_RE.test(hay) ||
          !SENIOR_RE.test(job.title);
        if (!passesSoft) {
          funnel.skippedNewGradSoft += 1;
          continue;
        }
      }
    } else {
      const hay =
        `${job.title} ${job.company} ${job.location} ${job.description}`.toLowerCase();
      const matchesQuery = query
        .toLowerCase()
        .split(/\s+or\s+|\s+/)
        .filter((part) => part.length > 2 && part !== "or")
        .some((part) => hay.includes(part.replace(/"/g, "")));
      if (!matchesQuery) {
        funnel.skippedTitle += 1;
        continue;
      }
    }

    kept.push(job);
  }

  const jobs = kept.sort((a, b) => b.matchScore - a.matchScore).slice(0, 40);
  funnel.kept = jobs.length;
  return { jobs, funnel };
}

export async function searchJobs(
  profile: UserProfile,
  options?: { query?: string; minScore?: number; allowDemoFallback?: boolean }
): Promise<JobListing[]> {
  const { jobs } = await searchJobsDetailed(profile, options);
  return jobs;
}
