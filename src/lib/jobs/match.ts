import type { JobListing, UserProfile, WorkMode } from "../types";

/** Default Software Engineer–family titles used for search + apply gating. */
export const DEFAULT_SE_TITLES = [
  "Software Engineer",
  "Backend Engineer",
  "Frontend Engineer",
  "Full Stack Engineer",
  "SWE",
  "New Grad Software Engineer",
  "Automation Engineer",
  "Full Stack Developer",
  "Backend Developer",
  "Frontend Developer",
  "Web Developer",
  "Platform Engineer",
];

const SE_FAMILY_RE =
  /\b(software|swe|sde|full[\s-]*stack|front[\s-]*end|back[\s-]*end|web|platform|devops|site\s*reliability|sre|automation|mobile|ios|android|cloud|infra(structure)?|ml|machine\s*learning|data)\b.*\b(engineer|developer|programmer|sde|swe)\b|\b(engineer|developer|programmer|sde|swe)\b.*\b(software|full[\s-]*stack|front[\s-]*end|back[\s-]*end|web|platform|devops|automation|mobile|ios|android)\b|\b(software\s*engineer|full[\s-]*stack\s*(engineer|developer)|front[\s-]*end\s*(engineer|developer)|back[\s-]*end\s*(engineer|developer)|swe|sde|new\s*grad\s*(swe|software)|automation\s*engineer|platform\s*engineer|web\s*developer)\b/i;

const NON_SE_RE =
  /\b(office\s*assistant|administrative\s*assistant|receptionist|sip\s*specialist|sales\s*(rep|associate)|customer\s*service|cashier|warehouse|truck\s*driver|nurse|dental|therapist|accountant|bookkeeper|paralegal|hr\s*coordinator|recruiter|barista|retail\s*associate)\b/i;

const REMOTE_RE = /\b(remote|work[\s-]*from[\s-]*home|wfh|distributed|anywhere)\b/i;
const HYBRID_RE = /\bhybrid\b/i;
const ONSITE_RE = /\b(on[\s-]*site|onsite|in[\s-]*office|office[\s-]*based)\b/i;
const FULLTIME_RE = /\b(full[\s-]*time|fulltime|fte|permanent)\b/i;
const NON_FULLTIME_RE = /\b(part[\s-]*time|contract|intern(ship)?|temporary|temp\b|freelance|gig)\b/i;

const NEW_GRAD_RE =
  /new\s*grad|entry[\s-]*level|junior|associate|early\s*career|university|campus|graduating|0[\s-]*2\s*years|intern|newgraduate|college\s*hire/i;

const SENIOR_RE = /senior|staff|principal|director|manager|lead\b|architect|ii\b|iii\b/i;

export function resolvePreferredTitles(profile: UserProfile): string[] {
  const titles = (profile.preferredTitles ?? [])
    .map((t) => t.trim())
    .filter(Boolean);
  return titles.length ? titles : DEFAULT_SE_TITLES;
}

export function resolveWorkModes(profile: UserProfile): WorkMode[] {
  if (profile.workModes?.length) return profile.workModes;
  if (profile.remoteOnly) return ["remote"];
  return ["remote", "hybrid", "onsite"];
}

export function resolveRequireFullTime(profile: UserProfile): boolean {
  if (typeof profile.requireFullTime === "boolean") return profile.requireFullTime;
  return true;
}

function normalizeTitleToken(title: string): string {
  return title
    .toLowerCase()
    .replace(/full[\s-]*stack/g, "fullstack")
    .replace(/front[\s-]*end/g, "frontend")
    .replace(/back[\s-]*end/g, "backend")
    .replace(/software\s*engineer/g, "swe")
    .replace(/[^a-z0-9+#.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the listing title is in the SE family or matches a preferred title. */
export function titleMatchesPreferred(
  jobTitle: string,
  preferredTitles: string[]
): boolean {
  const title = jobTitle.trim();
  if (!title) return false;
  if (NON_SE_RE.test(title)) return false;

  const normalizedJob = normalizeTitleToken(title);

  for (const preferred of preferredTitles) {
    const p = preferred.trim();
    if (!p) continue;
    const normalizedPref = normalizeTitleToken(p);
    if (!normalizedPref) continue;

    if (
      normalizedJob.includes(normalizedPref) ||
      normalizedPref.includes(normalizedJob)
    ) {
      return true;
    }

    // Token overlap for short aliases like SWE / SDE
    const prefTokens = normalizedPref.split(" ").filter((t) => t.length >= 2);
    if (
      prefTokens.length &&
      prefTokens.every((token) => normalizedJob.includes(token))
    ) {
      return true;
    }
  }

  // Soft SE-family gate so related roles still pass when preferred list is narrow
  return SE_FAMILY_RE.test(title);
}

export function detectWorkModes(job: JobListing): Set<WorkMode> {
  const hay = `${job.title} ${job.location} ${job.description}`;
  const modes = new Set<WorkMode>();

  if (job.remote || REMOTE_RE.test(hay) || /^remote$/i.test(job.location.trim())) {
    modes.add("remote");
  }
  if (HYBRID_RE.test(hay)) modes.add("hybrid");
  if (ONSITE_RE.test(hay) || (!job.remote && !REMOTE_RE.test(hay) && !HYBRID_RE.test(hay))) {
    // Physical location without remote/hybrid signals → onsite
    if (!modes.has("remote") || ONSITE_RE.test(hay)) modes.add("onsite");
  }
  if (modes.size === 0) modes.add("onsite");
  return modes;
}

export function jobMatchesWorkMode(
  job: JobListing,
  allowed: WorkMode[]
): boolean {
  if (!allowed.length) return true;
  const detected = detectWorkModes(job);
  return allowed.some((mode) => detected.has(mode));
}

export function jobMatchesEmploymentType(
  job: JobListing,
  requireFullTime: boolean
): boolean {
  if (!requireFullTime) return true;
  const hay = `${job.title} ${job.description} ${job.salary ?? ""}`;
  if (NON_FULLTIME_RE.test(hay) && !FULLTIME_RE.test(hay)) return false;
  // Most board listings are full-time unless marked otherwise
  return true;
}

/**
 * Resume-driven match percentage (0–100).
 * Weighted: title fit, skills overlap, experience signals, location/work mode.
 */
export function scoreJobMatchPercent(
  job: JobListing,
  profile: UserProfile
): number {
  const preferred = resolvePreferredTitles(profile);
  const hay = `${job.title} ${job.description} ${job.requirements.join(" ")}`.toLowerCase();
  const resumeHay = `${profile.resumeText} ${profile.headline} ${profile.summary} ${profile.skills.join(" ")}`.toLowerCase();

  // --- Title fit (0–35) ---
  let titleScore = 0;
  const jobTitleLower = job.title.toLowerCase();
  for (const title of preferred) {
    const t = title.toLowerCase();
    if (!t) continue;
    if (jobTitleLower.includes(t) || normalizeTitleToken(job.title).includes(normalizeTitleToken(title))) {
      titleScore = Math.max(titleScore, 35);
    } else {
      const core = t.replace(/\b(engineer|developer|programmer)\b/g, "").trim();
      if (core.length >= 3 && jobTitleLower.includes(core)) {
        titleScore = Math.max(titleScore, 22);
      }
    }
  }
  if (titleScore === 0 && SE_FAMILY_RE.test(job.title)) titleScore = 14;
  if (NON_SE_RE.test(job.title)) titleScore = 0;

  // Resume title echoes (e.g. resume says Software Engineer)
  for (const title of preferred) {
    const t = title.toLowerCase();
    if (t && resumeHay.includes(t) && jobTitleLower.includes(t.split(" ")[0] ?? t)) {
      titleScore = Math.min(35, titleScore + 4);
    }
  }

  // --- Skills overlap (0–40) ---
  const skills = profile.skills.length
    ? profile.skills
    : extractSkillHintsFromResume(profile.resumeText);
  let skillHits = 0;
  for (const skill of skills) {
    const s = skill.toLowerCase().trim();
    if (s.length < 2) continue;
    if (hay.includes(s)) skillHits += 1;
  }
  const skillDenom = Math.max(4, Math.min(skills.length || 8, 12));
  const skillScore = Math.round(
    Math.min(40, (skillHits / skillDenom) * 40)
  );

  // --- Experience / seniority alignment (0–15) ---
  let expScore = 8;
  if (profile.preferNewGrad !== false) {
    if (NEW_GRAD_RE.test(hay) || NEW_GRAD_RE.test(job.title)) expScore = 15;
    else if (SENIOR_RE.test(job.title) && !NEW_GRAD_RE.test(job.title)) expScore = 2;
    else expScore = 9;
  } else if (profile.yearsExperience >= 5 && SENIOR_RE.test(job.title)) {
    expScore = 15;
  } else if (profile.yearsExperience <= 2 && SENIOR_RE.test(job.title)) {
    expScore = 4;
  }

  // --- Location / work mode (0–10) ---
  let locationScore = 4;
  const modes = resolveWorkModes(profile);
  const detected = detectWorkModes(job);
  if (modes.some((m) => detected.has(m))) locationScore += 4;
  if (
    profile.preferredLocations?.some(
      (loc) =>
        job.location.toLowerCase().includes(loc.toLowerCase()) ||
        (loc.toLowerCase() === "remote" && detected.has("remote"))
    )
  ) {
    locationScore += 2;
  }
  locationScore = Math.min(10, locationScore);

  const total = titleScore + skillScore + expScore + locationScore;
  return Math.max(0, Math.min(100, Math.round(total)));
}

function extractSkillHintsFromResume(resumeText: string): string[] {
  const hints = [
    "JavaScript",
    "TypeScript",
    "Python",
    "React",
    "Next.js",
    "Node.js",
    "Java",
    "Go",
    "AWS",
    "Postgres",
    "SQL",
    "Docker",
    "Kubernetes",
    "GraphQL",
    "Tailwind",
  ];
  const found: string[] = [];
  const lower = resumeText.toLowerCase();
  for (const h of hints) {
    if (lower.includes(h.toLowerCase())) found.push(h);
  }
  return found;
}

/** Hard gate used by search display filters and automation apply. */
export function jobPassesSelectionFilters(
  job: JobListing,
  profile: UserProfile,
  minMatchScore: number
): boolean {
  const preferred = resolvePreferredTitles(profile);
  if (!titleMatchesPreferred(job.title, preferred)) return false;
  if (!jobMatchesWorkMode(job, resolveWorkModes(profile))) return false;
  if (!jobMatchesEmploymentType(job, resolveRequireFullTime(profile))) return false;
  if (job.matchScore < minMatchScore) return false;
  return true;
}
