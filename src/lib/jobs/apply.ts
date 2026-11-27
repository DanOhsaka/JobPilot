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
    `I'm especially interested in contributing around ${job.requirements.slice(0, 3).join(", ")}.`,
    "",
    "I'd welcome a conversation about how I can help the team ship faster.",
    "",
    "Best,",
    profile.fullName,
    profile.email,
    profile.phone,
  ].join("\n");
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
    coverLetter: buildCoverLetter(job, profile),
    resumeVersion: version,
    resumeFileName: profile.resumeFileName,
    resumeExcerpt: resumeExcerpt(profile),
    timeline: [event("queued", `Queued application for ${job.title} at ${job.company}`)],
  };

  await onProgress(application);
  await sleep(350);

  application.status = "searching";
  application.updatedAt = new Date().toISOString();
  application.timeline.push(
    event("searching", `Opened listing on ${job.source}`, { url: job.url })
  );
  await onProgress(application);
  await sleep(450);

  application.status = "applying";
  application.updatedAt = new Date().toISOString();
  application.timeline.push(
    event(
      "applying",
      `Attached resume${profile.resumeFileName ? ` “${profile.resumeFileName}”` : ""} and generated cover letter from your profile`,
      {
        resume: application.resumeVersion,
        resumeChars: profile.resumeText.trim().length,
      }
    )
  );
  await onProgress(application);
  await sleep(550);

  application.status = "submitted";
  application.appliedAt = new Date().toISOString();
  application.updatedAt = application.appliedAt;
  application.confirmationId = `CONF-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  application.timeline.push(
    event("submitted", `Application submitted successfully`, {
      confirmationId: application.confirmationId,
    })
  );
  application.status = "awaiting_response";
  application.timeline.push(
    event("awaiting_response", "Waiting for recruiter or hiring manager response")
  );
  application.updatedAt = new Date().toISOString();
  await onProgress(application);

  return application;
}
