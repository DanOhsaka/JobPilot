import { randomUUID } from "crypto";
import {
  appendApplicationArtifact,
  artifactFromApplication,
  upsertArtifactInStore,
} from "./artifacts";
import { generateInboundEmails } from "./gmail/client";
import {
  emailApplicationPacketToSelf,
  extractEmailAddress,
  fetchJobEmailsFromGmail,
  isNoReplyAddress,
  resolveGmailCredentials,
  sendGmailReply,
} from "./gmail/imap";
import { applyReply, draftEmailReply } from "./gmail/responder";
import { runApplicationPipeline } from "./jobs/apply";
import { jobPassesSelectionFilters } from "./jobs/match";
import { formatSearchStatsSummary, searchJobs, type JobSearchStats } from "./jobs/search";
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

function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export type AutomationResult = {
  searched: number;
  applied: Application[];
  skipped: number;
  emailsScanned: number;
  emailsNeedingResponse: number;
  emailsReplied: number;
  emailsDrafted: number;
  notifications: AppNotification[];
  continuousEnabled: boolean;
  nextScheduledRun?: string;
  searchStats?: JobSearchStats;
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
    emailsDrafted: 0,
    notifications: [],
    continuousEnabled: false,
  };

  await updateStore(async (data) => {
    const settings = { ...data.settings, ...overrides };
    data.settings = settings;
    result.continuousEnabled = settings.continuousEnabled;

    const today = dayKey();
    if (data.applicationsDayKey !== today) {
      data.applicationsDayKey = today;
      data.applicationsToday = 0;
    }

    const existingJobIds = new Set(data.applications.map((a) => a.jobId));
    // Search already filters by preferred SE titles + work mode + US-only; minScore
    // kept low so the Jobs tab can show near-misses, while apply uses the hard gate.
    const searchResult = await searchJobs(data.profile, {
      minScore: 0,
      allowDemoFallback: settings.demoMode,
    });
    const liveJobs = searchResult.jobs;
    data.jobs = liveJobs;
    result.searchStats = searchResult.stats;

    const matches = liveJobs
      .filter((job) =>
        jobPassesSelectionFilters(job, data.profile, settings.minMatchScore)
      )
      .filter((job) => !existingJobIds.has(job.id));
    result.searched = matches.length;

    const hasResume = Boolean(data.profile.resumeText.trim());
    const remainingToday = Math.max(
      0,
      (settings.maxApplicationsPerDay ?? 20) - (data.applicationsToday ?? 0)
    );

    if (settings.autoApply && !hasResume) {
      const n = notify(
        "automation",
        "Resume required before applying",
        "Add your resume in Settings. Automation searched jobs but did not apply."
      );
      data.notifications.unshift(n);
      result.notifications.push(n);
      result.skipped = matches.length;
    } else if (settings.autoApply && remainingToday <= 0) {
      const n = notify(
        "automation",
        "Daily apply limit reached",
        `Already applied to ${data.applicationsToday} roles today (limit ${settings.maxApplicationsPerDay}). Tracking and Gmail watch continue.`
      );
      data.notifications.unshift(n);
      result.notifications.push(n);
      result.skipped = matches.length;
    }

    const batchSize = Math.min(
      settings.maxApplicationsPerRun,
      remainingToday,
      matches.length
    );
    const batch =
      settings.autoApply && hasResume && remainingToday > 0
        ? matches.slice(0, batchSize)
        : [];
    result.skipped = Math.max(0, matches.length - batch.length);

    // Resolve Gmail early so successful applies can email cover letters to self.
    // Credentials come from settings (restored from localStorage before run) or
    // env GMAIL_USER / GMAIL_APP_PASSWORD on the host.
    const credentials = resolveGmailCredentials(settings);
    let warnedMissingGmail = false;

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

      const tailored =
        application.tailoredResume ||
        application.resumeExcerpt ||
        data.profile.resumeText;
      const artifact = artifactFromApplication(application, tailored);
      upsertArtifactInStore(data, artifact);
      await appendApplicationArtifact(artifact);

      application.emailedToSelf = false;
      if (application.coverLetter) {
        if (credentials) {
          try {
            await emailApplicationPacketToSelf({
              credentials,
              title: application.title,
              company: application.company,
              url: application.url,
              coverLetter: application.coverLetter,
              tailoredResume: tailored,
              resumeFileName: application.resumeFileName,
            });
            application.emailedToSelf = true;
            application.timeline.push({
              id: randomUUID(),
              at: new Date().toISOString(),
              type: "emailed_to_self",
              message: `Emailed cover letter + tailored resume to ${credentials.user} (Gmail Sent / Inbox)`,
            });
            const idx = data.applications.findIndex((a) => a.id === application.id);
            if (idx >= 0) data.applications[idx] = structuredClone(application);
          } catch (error) {
            application.emailedToSelf = false;
            const idx = data.applications.findIndex((a) => a.id === application.id);
            if (idx >= 0) data.applications[idx] = structuredClone(application);
            const n = notify(
              "automation",
              "Could not email cover letter to your Gmail",
              error instanceof Error
                ? error.message
                : "SMTP self-email failed — materials still saved in the app and CSV."
            );
            data.notifications.unshift(n);
            result.notifications.push(n);
          }
        } else if (!warnedMissingGmail) {
          warnedMissingGmail = true;
          const n = notify(
            "automation",
            "Connect Gmail to receive apply copies",
            "Save Gmail address + app password in Settings (or set GMAIL_USER / GMAIL_APP_PASSWORD). Cover letter was saved in the app and CSV, but not emailed."
          );
          data.notifications.unshift(n);
          result.notifications.push(n);
        }
      }

      result.applied.push(application);
      data.applicationsToday = (data.applicationsToday ?? 0) + 1;

      if (settings.notifyOnSubmit) {
        const n = notify(
          "application_submitted",
          `Applied to ${application.title}`,
          application.emailedToSelf && credentials
            ? `Submitted to ${application.company}. Cover letter emailed to ${credentials.user}. Confirmation ${application.confirmationId}.`
            : `Submitted to ${application.company} using ${application.resumeVersion}. Confirmation ${application.confirmationId}.`,
          { applicationId: application.id }
        );
        data.notifications.unshift(n);
        result.notifications.push(n);
      }
    }

    // Gmail: real IMAP when credentials exist; demo inbox only if demoMode.
    if (settings.gmailWatchEnabled) {
      if (credentials) {
        try {
          const existingIds = new Set(data.emails.map((e) => e.id));
          const inbound = await fetchJobEmailsFromGmail(
            credentials,
            data.applications,
            existingIds
          );
          for (const email of inbound) data.emails.unshift(email);
          if (inbound.length) {
            const n = notify(
              "automation",
              `Gmail: found ${inbound.length} job-related email(s)`,
              "Matched against your applications and queued drafts where a reply is needed."
            );
            data.notifications.unshift(n);
            result.notifications.push(n);
          }
        } catch (error) {
          const n = notify(
            "automation",
            "Gmail watch failed",
            error instanceof Error
              ? error.message
              : "Could not connect to Gmail. Check app password / env vars."
          );
          data.notifications.unshift(n);
          result.notifications.push(n);
        }
      } else if (settings.demoMode) {
        if (result.applied.length > 0 || data.applications.length > 0) {
          const inbound = generateInboundEmails(
            data.applications,
            data.profile,
            data.emails,
            { preferNeedsResponse: result.applied.length > 0 }
          );
          for (const email of inbound) data.emails.unshift(email);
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
          // Never draft or send to noreply / automated bounce addresses
          if (isNoReplyAddress(email.from)) {
            email.needsResponse = false;
            email.labels = Array.from(
              new Set([
                ...email.labels.filter((l) => l !== "NEEDS_REPLY"),
                "FYI",
                "NO_REPLY_SENDER",
              ])
            );
            continue;
          }

          const app = data.applications.find((a) => a.id === email.applicationId);
          const draft = draftEmailReply(email, data.profile, app);
          const send = !settings.requireReplyApproval;
          let updated = applyReply(email, draft, false);
          result.emailsDrafted += 1;

          if (send && credentials) {
            try {
              const to = extractEmailAddress(email.from);
              if (to && !isNoReplyAddress(to)) {
                await sendGmailReply({
                  credentials,
                  to,
                  subject: email.subject,
                  body: draft,
                });
                updated = applyReply(email, draft, true);
                result.emailsReplied += 1;
                if (app) {
                  if (app.status === "awaiting_response") app.status = "interview";
                  app.updatedAt = new Date().toISOString();
                  app.timeline.push({
                    id: randomUUID(),
                    at: new Date().toISOString(),
                    type: "email_replied",
                    message: `Auto-replied via Gmail: ${email.subject}`,
                  });
                }
                const n = notify(
                  "email_replied",
                  `Replied to ${email.company ?? "recruiter"}`,
                  `Sent response for: ${email.subject}`,
                  { emailId: email.id, applicationId: email.applicationId }
                );
                data.notifications.unshift(n);
                result.notifications.push(n);
              } else if (to && isNoReplyAddress(to)) {
                updated = {
                  ...updated,
                  needsResponse: false,
                  labels: Array.from(
                    new Set([
                      ...updated.labels.filter((l) => l !== "NEEDS_REPLY"),
                      "FYI",
                      "NO_REPLY_SENDER",
                    ])
                  ),
                };
              }
            } catch (error) {
              const n = notify(
                "automation",
                "Gmail send failed — draft saved",
                error instanceof Error ? error.message : "Could not send reply"
              );
              data.notifications.unshift(n);
              result.notifications.push(n);
            }
          } else if (send && !credentials) {
            // Demo / no credentials: mark replied locally only
            updated = applyReply(email, draft, true);
            result.emailsReplied += 1;
          }

          const idx = data.emails.findIndex((e) => e.id === email.id);
          if (idx >= 0) data.emails[idx] = updated;
        }
      }
    }

    const statsLine = result.searchStats
      ? formatSearchStatsSummary(result.searchStats)
      : "";
    const zeroHint =
      result.searched === 0 && statsLine
        ? ` No new apply targets — ${statsLine}.`
        : "";
    const runNote = notify(
      "automation",
      "Automation run finished",
      result.searched === 0
        ? `Applied to 0 new roles.${zeroHint} Search tab shows ${liveJobs.length} listing(s) after filters. Drafted ${result.emailsDrafted} email(s); sent ${result.emailsReplied}.`
        : `Found ${result.searched} new role(s) matching titles, work mode, and ≥${settings.minMatchScore}% resume match (${statsLine}); applied to ${result.applied.length}; drafted ${result.emailsDrafted} email(s); sent ${result.emailsReplied}.`
    );
    data.notifications.unshift(runNote);
    result.notifications.push(runNote);
    data.lastAutomationRun = new Date().toISOString();
    if (settings.continuousEnabled) {
      const mins = Math.max(5, settings.continuousIntervalMinutes || 30);
      data.nextScheduledRun = new Date(Date.now() + mins * 60_000).toISOString();
      result.nextScheduledRun = data.nextScheduledRun;
    } else {
      data.nextScheduledRun = undefined;
    }
    data.notifications = data.notifications.slice(0, 120);
    data.emails = data.emails.slice(0, 200);
    return data;
  });

  return result;
}

export async function respondToEmail(
  emailId: string,
  options?: { send?: boolean; customBody?: string }
): Promise<EmailMessage | null> {
  let updated: EmailMessage | null = null;
  let refuseNoReply = false;
  let sendError: string | null = null;

  await updateStore(async (data) => {
    const email = data.emails.find((e) => e.id === emailId);
    if (!email) return data;

    const app = data.applications.find((a) => a.id === email.applicationId);
    const draft =
      options?.customBody?.trim() ||
      email.responseDraft ||
      draftEmailReply(email, data.profile, app);
    const send = options?.send ?? !data.settings.requireReplyApproval;
    updated = applyReply(email, draft, false);

    if (send && isNoReplyAddress(email.from)) {
      refuseNoReply = true;
      updated = {
        ...updated,
        needsResponse: false,
        labels: Array.from(
          new Set([
            ...updated.labels.filter((l) => l !== "NEEDS_REPLY"),
            "FYI",
            "NO_REPLY_SENDER",
            "DRAFT_READY",
          ])
        ),
      };
    } else if (send) {
      const credentials = resolveGmailCredentials(data.settings);
      const to = extractEmailAddress(email.from);

      if (!credentials) {
        sendError =
          "Connect Gmail in Settings (address + app password) before sending. Replies go through real SMTP so they appear in Gmail Sent.";
      } else if (!to) {
        sendError = "Could not parse a recruiter email address from the From header.";
      } else if (isNoReplyAddress(to)) {
        refuseNoReply = true;
      } else {
        try {
          await sendGmailReply({
            credentials,
            to,
            subject: email.subject,
            body: draft,
          });
          updated = applyReply(email, draft, true);
          if (app) {
            if (app.status === "awaiting_response") app.status = "interview";
            app.updatedAt = new Date().toISOString();
            app.timeline.push({
              id: randomUUID(),
              at: new Date().toISOString(),
              type: "email_replied",
              message: `Replied via Gmail SMTP (Sent): ${email.subject}`,
            });
          }
          data.notifications.unshift(
            notify(
              "email_replied",
              `Replied to ${email.company ?? "recruiter"}`,
              `Sent via Gmail SMTP — check Sent for: ${email.subject}`,
              { emailId, applicationId: email.applicationId }
            )
          );
        } catch (error) {
          sendError =
            error instanceof Error
              ? error.message
              : "Gmail SMTP send failed — draft kept, nothing marked as sent.";
          // Keep draft only; do not mark responded
          updated = applyReply(email, draft, false);
        }
      }
    }

    const idx = data.emails.findIndex((e) => e.id === emailId);
    if (idx >= 0) data.emails[idx] = updated!;

    return data;
  });

  if (refuseNoReply) {
    throw new Error(
      "This sender looks like a no-reply address — replies would bounce. Draft saved only."
    );
  }
  if (sendError) {
    throw new Error(sendError);
  }

  return updated;
}
