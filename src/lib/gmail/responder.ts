import type { Application, EmailMessage, UserProfile } from "../types";

export function draftEmailReply(
  email: EmailMessage,
  profile: UserProfile,
  application?: Application
): string {
  const firstName = profile.fullName.split(" ")[0] ?? profile.fullName;
  const role = application?.title ?? "the role";
  const company = email.company ?? application?.company ?? "your team";
  const lower = email.body.toLowerCase();

  if (lower.includes("availability") || lower.includes("time slot") || lower.includes("intro call")) {
    return [
      `Hi,`,
      "",
      `Thank you for reaching out about ${role} at ${company}. I'm excited to continue the conversation.`,
      "",
      `I'm available for a 30-minute call at either of these times (America/Chicago):`,
      `- Tuesday 10:00–10:30 AM`,
      `- Wednesday 2:00–2:30 PM`,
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

  if (lower.includes("proud") || lower.includes("project") || lower.includes("written answer")) {
    return [
      `Hi,`,
      "",
      `Thanks for the follow-up. The project I'm most proud of recently is a job-application automation and tracking system: it searches matching roles, submits applications, documents every step on a dashboard, and watches Gmail for recruiter replies that need a response.`,
      "",
      `I cared about making the status timeline easy to scan and keeping notifications useful rather than noisy — the same product instincts I'd bring to ${company}.`,
      "",
      `Happy to walk through architecture or tradeoffs on a call.`,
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
