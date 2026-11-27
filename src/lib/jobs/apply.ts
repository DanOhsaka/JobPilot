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

export function buildCoverLetter(job: JobListing, profile: UserProfile): string {
  return [
    `Dear ${job.company} Hiring Team,`,
    "",
    `I'm applying for the ${job.title} role. ${profile.headline}.`,
    "",
    profile.summary,
    "",
    `My background in ${profile.skills.slice(0, 5).join(", ")} maps well to what you're hiring for, especially around ${job.requirements.slice(0, 3).join(", ")}.`,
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
  const now = new Date().toISOString();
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
    resumeVersion: "resume-v1",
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
    event("applying", "Filled application form with profile, resume, and cover letter", {
      resume: application.resumeVersion,
    })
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
