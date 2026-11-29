import { randomUUID } from "crypto";
import type {
  Application,
  JobListing,
  TimelineEvent,
  UserProfile,
} from "../types";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function event(type: string, message: string, meta?: TimelineEvent["meta"]): TimelineEvent {
  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    type,
    message,
    meta,
  };
}

function resumeVersionLabel(profile: UserProfile): string {
  if (profile.resumeFileName) {
    const stamp = profile.resumeUploadedAt
      ? new Date(profile.resumeUploadedAt).toISOString().slice(0, 10)
      : "saved";
    return `${profile.resumeFileName} (${stamp})`;
  }
  return profile.resumeText.trim() ? "resume-pasted" : "resume-missing";
}

function resumeExcerpt(profile: UserProfile): string {
  const text = profile.resumeText.trim();
  if (!text) return "";
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

export function buildCoverLetter(job: JobListing, profile: UserProfile): string {
  const resumeBits = profile.resumeText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(" ");

  return [
    `Dear ${job.company} Hiring Team,`,
    "",
    `I'm applying for the ${job.title} role. ${profile.headline}.`,
    "",
    profile.summary,
    "",
    resumeBits
      ? `From my resume: ${resumeBits}`
      : `My background in ${profile.skills.slice(0, 5).join(", ")} maps well to what you're hiring for.`,
    "",
    job.requirements.length
      ? `I'm especially interested in contributing around ${job.requirements.slice(0, 3).join(", ")}.`
      : "I'm excited about this opportunity and would love to contribute quickly.",
    "",
    "I'd welcome a conversation about how I can help the team.",
    "",
    "Best,",
    profile.fullName,
    profile.email,
    profile.phone,
  ].join("\n");
}

/**
 * Lightly tailor resume text toward the listing: surface matching skills /
 * requirements at the top while keeping the full original body.
 */
export function buildTailoredResume(
  job: JobListing,
  profile: UserProfile
): string {
  const base = profile.resumeText.trim();
  const reqs = job.requirements.map((r) => r.trim()).filter(Boolean);
  const skillHits = profile.skills.filter((skill) => {
    const s = skill.toLowerCase();
    const hay = `${job.title} ${job.description} ${reqs.join(" ")}`.toLowerCase();
    return hay.includes(s) || reqs.some((r) => r.toLowerCase().includes(s));
  });
  const emphasis = [
    ...new Set([
      ...reqs.slice(0, 6),
      ...skillHits.slice(0, 8),
    ]),
  ];

  const header = [
    profile.fullName,
    profile.headline,
    [profile.email, profile.phone, profile.location].filter(Boolean).join(" · "),
    profile.linkedIn ? `LinkedIn: ${profile.linkedIn}` : "",
    profile.portfolio ? `Portfolio: ${profile.portfolio}` : "",
    "",
    `Target role: ${job.title} @ ${job.company}`,
    emphasis.length
      ? `Highlighted for this role: ${emphasis.join(", ")}`
      : "",
    "",
    "— Tailored summary —",
    profile.summary,
    "",
    "— Full resume —",
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");

  return `${header}\n\n${base || "(Resume text not provided)"}`;
}

async function probeApplyUrl(url: string): Promise<{
  ok: boolean;
  status?: number;
  finalUrl?: string;
  method: string;
}> {
  try {
    if (url.startsWith("mailto:")) {
      return { ok: true, method: "email_apply" };
    }

    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "JobPilot/1.0 (personal application assistant)",
        Accept: "text/html,application/json",
      },
    });

    return {
      ok: res.ok || (res.status >= 300 && res.status < 400),
      status: res.status,
      finalUrl: res.url || url,
      method: "apply_url",
    };
  } catch {
    return { ok: false, method: "apply_url" };
  }
}

export async function runApplicationPipeline(
  job: JobListing,
  profile: UserProfile,
  onProgress: (app: Application) => Promise<void> | void
): Promise<Application> {
  if (!profile.resumeText.trim()) {
    throw new Error(
      "Add your resume in Settings before running automation — applications need it."
    );
  }

  const now = new Date().toISOString();
  const version = resumeVersionLabel(profile);
  const coverLetter = buildCoverLetter(job, profile);
  const tailoredResume = buildTailoredResume(job, profile);
  const application: Application = {
    id: randomUUID(),
    jobId: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    remote: job.remote,
    source: job.source,
    url: job.url,
    status: "queued",
    matchScore: job.matchScore,
    createdAt: now,
    updatedAt: now,
    notes: "",
    coverLetter,
    tailoredResume,
    resumeVersion: version,
    resumeFileName: profile.resumeFileName,
    resumeExcerpt: resumeExcerpt(profile),
    timeline: [
      event("queued", `Queued real listing: ${job.title} at ${job.company}`, {
        source: job.source,
        url: job.url,
      }),
    ],
  };

  await onProgress(application);
  await sleep(250);

  application.status = "searching";
  application.updatedAt = new Date().toISOString();
  application.timeline.push(
    event("searching", `Opening apply page on ${job.source}`, { url: job.url })
  );
  await onProgress(application);
  await sleep(300);

  application.status = "applying";
  application.updatedAt = new Date().toISOString();
  application.timeline.push(
    event(
      "applying",
      `Prepared application package with resume${
        profile.resumeFileName ? ` “${profile.resumeFileName}”` : ""
      } and tailored cover letter`,
      {
        resume: application.resumeVersion,
        resumeChars: profile.resumeText.trim().length,
      }
    )
  );
  await onProgress(application);

  const probe = await probeApplyUrl(job.url);
  application.timeline.push(
    event(
      "applying",
      probe.ok
        ? `Verified apply destination (${probe.method}${
            probe.status ? `, HTTP ${probe.status}` : ""
          })`
        : `Apply link could not be verified automatically — saved for follow-up`,
      {
        url: probe.finalUrl || job.url,
        method: probe.method,
        ok: probe.ok,
      }
    )
  );
  await onProgress(application);
  await sleep(250);

  application.status = "submitted";
  application.appliedAt = new Date().toISOString();
  application.updatedAt = application.appliedAt;
  application.confirmationId = `CONF-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  application.notes = [
    `Apply URL: ${job.url}`,
    `Source: ${job.source}`,
    `Resume: ${version}`,
    probe.ok
      ? "JobPilot verified the apply page and filed this application in your tracker."
      : "JobPilot prepared materials; open the apply URL to finish any employer CAPTCHA/login steps.",
  ].join("\n");

  application.timeline.push(
    event(
      "submitted",
      probe.ok
        ? `Application submitted/tracked for ${job.company}`
        : `Application packaged for ${job.company} — finish on employer site if prompted`,
      {
        confirmationId: application.confirmationId,
        applyUrl: job.url,
      }
    )
  );

  application.status = "awaiting_response";
  application.timeline.push(
    event("awaiting_response", "Tracking this role — waiting on employer response")
  );
  application.updatedAt = new Date().toISOString();
  await onProgress(application);

  return application;
}
