import { randomUUID } from "crypto";
import { generateInboundEmails } from "./gmail/client";
import { applyReply, draftEmailReply } from "./gmail/responder";
import { runApplicationPipeline } from "./jobs/apply";
import { searchJobs } from "./jobs/search";
import { updateStore } from "./store";
import type {
  AppNotification,
  Application,
  AutomationSettings,
  EmailMessage,
} from "./types";

function notify(
  type: AppNotification["type"],
  title: string,
  body: string,
  extras?: Partial<AppNotification>
): AppNotification {
  return {
    id: randomUUID(),
    type,
    title,
    body,
    createdAt: new Date().toISOString(),
    read: false,
    ...extras,
  };
}

export type AutomationResult = {
  searched: number;
  applied: Application[];
  skipped: number;
  emailsScanned: number;
  emailsNeedingResponse: number;
  emailsReplied: number;
  notifications: AppNotification[];
};

export async function runAutomationCycle(
  overrides?: Partial<AutomationSettings>
): Promise<AutomationResult> {
  const result: AutomationResult = {
    searched: 0,
    applied: [],
    skipped: 0,
    emailsScanned: 0,
    emailsNeedingResponse: 0,
    emailsReplied: 0,
    notifications: [],
  };

  await updateStore(async (data) => {
    const settings = { ...data.settings, ...overrides };
    data.settings = settings;

    const existingJobIds = new Set(data.applications.map((a) => a.jobId));
    const liveJobs = await searchJobs(data.profile, {
      minScore: 0,
      allowDemoFallback: settings.demoMode,
    });
    data.jobs = liveJobs;

    const matches = liveJobs
      .filter((job) => job.matchScore >= settings.minMatchScore)
      .filter((job) => !existingJobIds.has(job.id));
    result.searched = matches.length;

    const hasResume = Boolean(data.profile.resumeText.trim());
    if (settings.autoApply && !hasResume) {
      const n = notify(
        "automation",
        "Resume required before applying",
        "Add your resume in Settings (upload or paste). Automation searched jobs but did not apply."
      );
      data.notifications.unshift(n);
      result.notifications.push(n);
      result.skipped = matches.length;
    }

    const batch =
      settings.autoApply && hasResume
        ? matches.slice(0, settings.maxApplicationsPerRun)
        : [];
    if (hasResume || !settings.autoApply) {
      result.skipped = Math.max(0, matches.length - batch.length);
    }

    for (const job of batch) {
      const application = await runApplicationPipeline(
        job,
        data.profile,
        async (partial) => {
          const idx = data.applications.findIndex((a) => a.id === partial.id);
          if (idx >= 0) data.applications[idx] = structuredClone(partial);
          else data.applications.unshift(structuredClone(partial));
        }
      );

      result.applied.push(application);

      if (settings.notifyOnSubmit) {
        const n = notify(
          "application_submitted",
          `Applied to ${application.title}`,
          `Submitted to ${application.company} using ${application.resumeVersion}. Confirmation ${application.confirmationId}.`,
          { applicationId: application.id }
        );
        data.notifications.unshift(n);
        result.notifications.push(n);
      }
    }

    if (settings.gmailWatchEnabled && settings.demoMode) {
      // Demo inbox only — real Gmail needs OAuth.
      if (result.applied.length > 0 || data.applications.length > 0) {
        const inbound = generateInboundEmails(
          data.applications,
          data.profile,
          data.emails,
          { preferNeedsResponse: result.applied.length > 0 }
        );
        for (const email of inbound) {
          data.emails.unshift(email);
        }
      }

      const pending = data.emails.filter((e) => e.needsResponse && !e.responded);
      result.emailsScanned = data.emails.length;
      result.emailsNeedingResponse = pending.length;

      for (const email of pending) {
        if (settings.notifyOnEmail) {
          const n = notify(
            "email_needs_response",
            `Email needs a reply: ${email.company ?? "Recruiter"}`,
            email.subject,
            { emailId: email.id, applicationId: email.applicationId }
          );
          data.notifications.unshift(n);
          result.notifications.push(n);
        }

        if (settings.autoReplyEmails) {
          const app = data.applications.find((a) => a.id === email.applicationId);
          const draft = draftEmailReply(email, data.profile, app);
          const send = !settings.requireReplyApproval;
          const updated = applyReply(email, draft, send);
          const idx = data.emails.findIndex((e) => e.id === email.id);
          if (idx >= 0) data.emails[idx] = updated;

          if (send) {
            result.emailsReplied += 1;
            if (app) {
              app.status = "interview";
              app.updatedAt = new Date().toISOString();
              app.timeline.push({
                id: randomUUID(),
                at: new Date().toISOString(),
                type: "email_replied",
                message: `Auto-replied to recruiter email: ${email.subject}`,
              });
              app.notes = [app.notes, `Auto-replied on ${new Date().toLocaleString()}`]
                .filter(Boolean)
                .join("\n");
            }
            const n = notify(
              "email_replied",
              `Replied to ${email.company ?? "recruiter"}`,
              `Sent response for: ${email.subject}`,
              { emailId: email.id, applicationId: email.applicationId }
            );
            data.notifications.unshift(n);
            result.notifications.push(n);
          }
        }
      }
    }

    const runNote = notify(
      "automation",
      "Automation run finished",
      `Searched ${result.searched} new matches, applied to ${result.applied.length}, replied to ${result.emailsReplied} email(s).`
    );
    data.notifications.unshift(runNote);
    result.notifications.push(runNote);
    data.lastAutomationRun = new Date().toISOString();
    data.notifications = data.notifications.slice(0, 100);
    return data;
  });

  return result;
}

export async function respondToEmail(
  emailId: string,
  options?: { send?: boolean; customBody?: string }
): Promise<EmailMessage | null> {
  let updated: EmailMessage | null = null;

  await updateStore((data) => {
    const email = data.emails.find((e) => e.id === emailId);
    if (!email) return data;

    const app = data.applications.find((a) => a.id === email.applicationId);
    const draft =
      options?.customBody?.trim() ||
      email.responseDraft ||
      draftEmailReply(email, data.profile, app);
    const send = options?.send ?? !data.settings.requireReplyApproval;
    updated = applyReply(email, draft, send);

    const idx = data.emails.findIndex((e) => e.id === emailId);
    if (idx >= 0) data.emails[idx] = updated;

    if (send) {
      if (app) {
        app.status = "interview";
        app.updatedAt = new Date().toISOString();
        app.timeline.push({
          id: randomUUID(),
          at: new Date().toISOString(),
          type: "email_replied",
          message: `Replied to recruiter email: ${email.subject}`,
        });
      }
      data.notifications.unshift(
        notify(
          "email_replied",
          `Replied to ${email.company ?? "recruiter"}`,
          `Sent response for: ${email.subject}`,
          { emailId, applicationId: email.applicationId }
        )
      );
    }

    return data;
  });

  return updated;
}
