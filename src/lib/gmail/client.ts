import { randomUUID } from "crypto";
import type { Application, EmailMessage, UserProfile } from "../types";

const RECRUITER_TEMPLATES = [
  {
    subject: (company: string, title: string) =>
      `Re: Your application for ${title} at ${company}`,
    body: (name: string, company: string, title: string) =>
      `Hi ${name},\n\nThanks for applying to the ${title} role at ${company}. Could you share your earliest availability for a 30-minute intro call next week?\n\nBest,\nRecruiting Team\n${company}`,
    needsResponse: true,
  },
  {
    subject: (company: string, title: string) =>
      `${company} — quick follow-up on ${title}`,
    body: (name: string, company: string) =>
      `Hello ${name},\n\nWe reviewed your materials and would like a short written answer: what project are you most proud of from the last year, and why?\n\nThank you,\nTalent Team\n${company}`,
    needsResponse: true,
  },
  {
    subject: (company: string) => `${company} application received`,
    body: (name: string, company: string, title: string) =>
      `Hi ${name},\n\nThis confirms we received your application for ${title} at ${company}. No action needed right now — we'll be in touch if we move forward.\n\nRegards,\n${company} Careers`,
    needsResponse: false,
  },
];

export function generateInboundEmails(
  applications: Application[],
  profile: UserProfile,
  existingEmails: EmailMessage[] = [],
  options?: { preferNeedsResponse?: boolean }
): EmailMessage[] {
  const eligible = applications.filter(
    (a) => a.status === "awaiting_response" || a.status === "submitted"
  );
  if (eligible.length === 0) return [];

  const pick =
    eligible.find(
      (app) =>
        !existingEmails.some(
          (e) => e.applicationId === app.id && e.needsResponse && !e.responded
        )
    ) ?? eligible[0];

  if (!pick) return [];

  // Skip if this application already has an open needs-response thread.
  if (
    existingEmails.some(
      (e) => e.applicationId === pick.id && e.needsResponse && !e.responded
    )
  ) {
    return [];
  }

  const templates = options?.preferNeedsResponse
    ? RECRUITER_TEMPLATES.filter((t) => t.needsResponse)
    : RECRUITER_TEMPLATES;
  const template =
    templates[Math.floor(Math.random() * templates.length)] ?? RECRUITER_TEMPLATES[0]!;
  const from = `recruiting@${pick.company.toLowerCase().replace(/\s+/g, "")}.example.com`;
  const firstName = profile.fullName.split(" ")[0] ?? profile.fullName;

  return [
    {
      id: randomUUID(),
      threadId: randomUUID(),
      from,
      to: profile.email,
      subject: template.subject(pick.company, pick.title),
      snippet: template.body(firstName, pick.company, pick.title).slice(0, 120),
      body: template.body(firstName, pick.company, pick.title),
      receivedAt: new Date().toISOString(),
      applicationId: pick.id,
      company: pick.company,
      needsResponse: template.needsResponse,
      responded: false,
      labels: [
        "INBOX",
        "JOB_APPLICATION",
        ...(template.needsResponse ? ["NEEDS_REPLY"] : []),
      ],
    },
  ];
}

export function createSeedInbox(
  applications: Application[],
  profile: UserProfile
): EmailMessage[] {
  if (applications.length === 0) return [];
  const app = applications[0]!;
  return [
    {
      id: randomUUID(),
      threadId: randomUUID(),
      from: `talent@${app.company.toLowerCase().replace(/\s+/g, "")}.example.com`,
      to: profile.email,
      subject: `Availability for ${app.title} intro call?`,
      snippet: `Hi ${profile.fullName.split(" ")[0]}, thanks for applying — can you share two time slots next week?`,
      body: `Hi ${profile.fullName.split(" ")[0] ?? "there"},\n\nThanks for applying to ${app.title} at ${app.company}. Could you share two time slots that work for a 30-minute intro call next week?\n\nLooking forward to hearing from you,\nTalent Partner\n${app.company}`,
      receivedAt: new Date().toISOString(),
      applicationId: app.id,
      company: app.company,
      needsResponse: true,
      responded: false,
      labels: ["INBOX", "JOB_APPLICATION", "NEEDS_REPLY"],
    },
  ];
}
