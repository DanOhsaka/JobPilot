import type { Application, EmailMessage, UserProfile } from "../types";

function detectIntent(text: string): string {
  const lower = text.toLowerCase();
  if (
    /availability|time slot|schedule|calendly|intro call|phone screen|zoom|meet/.test(
      lower
    )
  ) {
    return "scheduling";
  }
  if (/coding challenge|assessment|hackerrank|codility|take.?home|assignment/.test(lower)) {
    return "assessment";
  }
  if (/interview|onsite|panel|final round/.test(lower)) {
    return "interview";
  }
  if (/offer|compensation|salary|start date/.test(lower)) {
    return "offer";
  }
  if (/proud|project|tell us about|written answer|why (do )?you|question/.test(lower)) {
    return "screening_questions";
  }
  if (/resume|cv|portfolio|github|linkedin/.test(lower) && /please|share|send|attach|provide/.test(lower)) {
    return "materials";
  }
  if (/reject|unfortunately|not moving forward|other candidates/.test(lower)) {
    return "rejection";
  }
  if (/received your application|thanks for applying|application (has been )?received/.test(lower)) {
    return "confirmation";
  }
  return "general";
}

export function draftEmailReply(
  email: EmailMessage,
  profile: UserProfile,
  application?: Application
): string {
  const firstName = profile.fullName.split(" ")[0] ?? profile.fullName;
  const role = application?.title ?? "the role";
  const company = email.company ?? application?.company ?? "your team";
  const intent = detectIntent(`${email.subject}\n${email.body}`);
  const resumeNote = profile.resumeFileName
    ? `My current resume on file is “${profile.resumeFileName}”.`
    : "Happy to resend my resume if helpful.";

  if (intent === "scheduling") {
    return [
      `Hi,`,
      "",
      `Thank you for reaching out about ${role} at ${company}. I'm excited to continue.`,
      "",
      `I'm available for a 30-minute call (America/Chicago):`,
      `- Tuesday 10:00–10:30 AM`,
      `- Wednesday 2:00–2:30 PM`,
      `- Thursday 11:00–11:30 AM`,
      "",
      `Happy to adjust if another window works better.`,
      "",
      `Best,`,
      firstName,
      profile.fullName,
      profile.email,
      profile.phone,
    ].join("\n");
  }

  if (intent === "assessment") {
    return [
      `Hi,`,
      "",
      `Thanks for sending the next step for ${role} at ${company}. I've noted the assessment/challenge and will complete it by the requested deadline.`,
      "",
      `Please confirm the due date and any setup details if they weren't already included.`,
      "",
      `Best,`,
      firstName,
      profile.email,
    ].join("\n");
  }

  if (intent === "interview") {
    return [
      `Hi,`,
      "",
      `Thank you — I'm looking forward to the interview for ${role} at ${company}.`,
      "",
      `Please share the agenda, interviewers (if available), and video-call link. I'll come prepared.`,
      "",
      `Best regards,`,
      profile.fullName,
      profile.email,
      profile.phone,
    ].join("\n");
  }

  if (intent === "offer") {
    return [
      `Hi,`,
      "",
      `Thank you for the update regarding ${role} at ${company}. I'm grateful for the consideration and will review the details carefully.`,
      "",
      `Could you share the full offer details and timeline for response when convenient?`,
      "",
      `Best regards,`,
      profile.fullName,
      profile.email,
    ].join("\n");
  }

  if (intent === "screening_questions") {
    return [
      `Hi,`,
      "",
      `Thanks for the follow-up on ${role} at ${company}.`,
      "",
      `A recent project I'm proud of is building JobPilot, a personal job-search system that searches live openings, applies with my resume, tracks every application timeline, and drafts recruiter email replies from context.`,
      "",
      `I focused on reliable status tracking and useful notifications — the same product instincts I'd bring to ${company}. Happy to go deeper on a call.`,
      "",
      `Best,`,
      firstName,
      profile.email,
    ].join("\n");
  }

  if (intent === "materials") {
    return [
      `Hi,`,
      "",
      `Happy to help — ${resumeNote}`,
      "",
      profile.linkedIn ? `LinkedIn: ${profile.linkedIn}` : "",
      profile.portfolio ? `Portfolio: ${profile.portfolio}` : "",
      "",
      `Please let me know if you need any other materials for ${role}.`,
      "",
      `Best,`,
      profile.fullName,
      profile.email,
    ]
      .filter(Boolean)
      .join("\n");
  }

  if (intent === "rejection") {
    return [
      `Hi,`,
      "",
      `Thank you for letting me know and for considering my application for ${role} at ${company}. I appreciate your time and wish the team all the best.`,
      "",
      `Best regards,`,
      profile.fullName,
    ].join("\n");
  }

  if (intent === "confirmation") {
    return [
      `Hi,`,
      "",
      `Thanks for confirming you received my application for ${role} at ${company}. I appreciate the update and look forward to hearing about next steps.`,
      "",
      `Best,`,
      firstName,
      profile.email,
    ].join("\n");
  }

  return [
    `Hi,`,
    "",
    `Thank you for your note regarding my application for ${role} at ${company}. I've reviewed your message and I'm happy to help with next steps.`,
    "",
    `Please let me know what you need from me, or feel free to propose a time to talk.`,
    "",
    `Best regards,`,
    profile.fullName,
    profile.email,
    profile.phone,
  ].join("\n");
}

export function applyReply(
  email: EmailMessage,
  draft: string,
  send: boolean
): EmailMessage {
  if (!send) {
    return {
      ...email,
      responseDraft: draft,
      labels: Array.from(new Set([...email.labels, "DRAFT_READY"])),
    };
  }

  return {
    ...email,
    responseDraft: draft,
    responseBody: draft,
    responded: true,
    needsResponse: false,
    responseSentAt: new Date().toISOString(),
    labels: Array.from(
      new Set([
        ...email.labels.filter((l) => l !== "NEEDS_REPLY" && l !== "DRAFT_READY"),
        "REPLIED",
      ])
    ),
  };
}
