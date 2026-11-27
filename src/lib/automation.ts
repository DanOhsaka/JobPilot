import { randomUUID } from "crypto";
import { generateInboundEmails } from "./gmail/client";
import {
  extractEmailAddress,
  fetchJobEmailsFromGmail,
  isNoReplyAddress,
  resolveGmailCredentials,
  sendGmailReply,
} from "./gmail/imap";
import { applyReply, draftEmailReply } from "./gmail/responder";
import { runApplicationPipeline } from "./jobs/apply";
import {
  explainApplicationOutOfScope,
  explainJobFilterRejection,
} from "./jobs/match";
import { searchJobsDetailed } from "./jobs/search";
import { updateStore } from "./store";
import type {
  AppNotification,
  Application,
  AutomationSettings,
  EmailMessage,
} from "./types";

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${ms / 1000}s`)),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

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

export type AutomationSkipBreakdown = {
  listingsFetched: number;
  matchedFilters: number;
  alreadyTracked: number;
  eligible: number;
  applied: number;
  skippedTitle: number;
  skippedWorkMode: number;
  skippedEmployment: number;
  skippedNonUs: number;
  skippedLowMatch: number;
  skippedNewGradSoft: number;
  skippedDayCap: boolean;
  skippedNoResume: boolean;
  skippedAutoApplyOff: boolean;
  outOfScopeTagged: number;
};

export type AutomationResult = {
  /** Eligible new roles after filters + de-dupe (legacy field name). */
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
  skipBreakdown: AutomationSkipBreakdown;
  /** Human-readable one-liner for toasts / CLI. */
  summary: string;
};

function emptyBreakdown(): AutomationSkipBreakdown {
  return {
    listingsFetched: 0,
    matchedFilters: 0,
    alreadyTracked: 0,
    eligible: 0,
    applied: 0,
    skippedTitle: 0,
    skippedWorkMode: 0,
    skippedEmployment: 0,
    skippedNonUs: 0,
    skippedLowMatch: 0,
    skippedNewGradSoft: 0,
    skippedDayCap: false,
    skippedNoResume: false,
    skippedAutoApplyOff: false,
    outOfScopeTagged: 0,
  };
}

function buildRunSummary(
  breakdown: AutomationSkipBreakdown,
  minMatchScore: number
): string {
  const parts = [
    `Fetched ${breakdown.listingsFetched} listing(s)`,
    `${breakdown.matchedFilters} passed filters (≥${minMatchScore}% / titles / work mode / US)`,
    `${breakdown.alreadyTracked} already tracked`,
    `applied ${breakdown.applied}`,
  ];
  const skipBits: string[] = [];
  if (breakdown.skippedNonUs) skipBits.push(`${breakdown.skippedNonUs} non-US`);
  if (breakdown.skippedTitle) skipBits.push(`${breakdown.skippedTitle} title`);
  if (breakdown.skippedWorkMode) {
    skipBits.push(`${breakdown.skippedWorkMode} work-mode`);
  }
  if (breakdown.skippedEmployment) {
    skipBits.push(`${breakdown.skippedEmployment} not full-time`);
  }
  if (breakdown.skippedLowMatch) {
    skipBits.push(`${breakdown.skippedLowMatch} below min match`);
  }
  if (breakdown.skippedNewGradSoft) {
    skipBits.push(`${breakdown.skippedNewGradSoft} senior/non-new-grad`);
  }
  if (breakdown.skippedNoResume) skipBits.push("resume required");
  if (breakdown.skippedDayCap) skipBits.push("daily cap reached");
  if (breakdown.skippedAutoApplyOff) skipBits.push("auto-apply off");
  if (skipBits.length) parts.push(`skipped: ${skipBits.join(", ")}`);
  if (breakdown.outOfScopeTagged) {
    parts.push(
      `tagged ${breakdown.outOfScopeTagged} prior app(s) out-of-scope (excluded from Active counts)`
    );
  }
  return parts.join(" · ");
}

export async function runAutomationCycle(
  overrides?: Partial<AutomationSettings>
): Promise<AutomationResult> {
  const breakdown = emptyBreakdown();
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
    skipBreakdown: breakdown,
    summary: "",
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

    // Tag prior apps that violate current US / SE / full-time filters so
    // Active counts reflect in-scope applies only.
    let tagged = 0;
    for (const app of data.applications) {
      const reason = explainApplicationOutOfScope(app, data.profile);
      if (reason) {
        if (!app.outOfScope) tagged += 1;
        app.outOfScope = true;
        app.outOfScopeReason = reason;
      } else if (app.outOfScope) {
        app.outOfScope = false;
        app.outOfScopeReason = undefined;
      }
    }
    breakdown.outOfScopeTagged = tagged;

    const existingJobIds = new Set(data.applications.map((a) => a.jobId));
    // Search already filters by preferred SE titles + work mode + US-only; minScore
    // kept low so the Jobs tab can show near-misses, while apply uses the hard gate.
    const { jobs: liveJobs, funnel } = await searchJobsDetailed(data.profile, {
      minScore: 0,
      allowDemoFallback: settings.demoMode,
    });
    data.jobs = liveJobs;
    breakdown.listingsFetched = funnel.fetched;
    breakdown.skippedTitle = funnel.skippedTitle;
    breakdown.skippedWorkMode = funnel.skippedWorkMode;
    breakdown.skippedEmployment = funnel.skippedEmployment;
    breakdown.skippedNonUs = funnel.skippedNonUs;
    breakdown.skippedNewGradSoft = funnel.skippedNewGradSoft;

    // Apply minMatchScore gate here (search used minScore: 0 for the Jobs tab).
    for (const job of liveJobs) {
      if (job.matchScore < settings.minMatchScore) breakdown.skippedLowMatch += 1;
    }

    const matched = liveJobs.filter(
      (job) => !explainJobFilterRejection(job, data.profile, settings.minMatchScore)
    );
    breakdown.matchedFilters = matched.length;

    const alreadyTracked = matched.filter((job) => existingJobIds.has(job.id));
    breakdown.alreadyTracked = alreadyTracked.length;

    const matches = matched.filter((job) => !existingJobIds.has(job.id));
    breakdown.eligible = matches.length;
    result.searched = matches.length;

    const hasResume = Boolean(data.profile.resumeText.trim());
    const remainingToday = Math.max(
      0,
      (settings.maxApplicationsPerDay ?? 20) - (data.applicationsToday ?? 0)
    );

    if (!settings.autoApply) {
      breakdown.skippedAutoApplyOff = true;
      result.skipped = matches.length;
    } else if (!hasResume) {
      breakdown.skippedNoResume = true;
      const n = notify(
        "automation",
        "Resume required before applying",
        "Add your resume in Settings. Automation searched jobs but did not apply."
      );
      data.notifications.unshift(n);
      result.notifications.push(n);
      result.skipped = matches.length;
    } else if (remainingToday <= 0) {
      breakdown.skippedDayCap = true;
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

      // New applies that somehow fail scope still get tagged.
      const scopeReason = explainApplicationOutOfScope(application, data.profile);
      if (scopeReason) {
        application.outOfScope = true;
        application.outOfScopeReason = scopeReason;
      }

      result.applied.push(application);
      data.applicationsToday = (data.applicationsToday ?? 0) + 1;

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
    breakdown.applied = result.applied.length;

    // Gmail: real IMAP when credentials exist; demo inbox only if demoMode.
    if (settings.gmailWatchEnabled) {
      const credentials = resolveGmailCredentials(settings);
      if (credentials) {
        try {
          const existingIds = new Set(data.emails.map((e) => e.id));
          const inbound = await withTimeout(
            fetchJobEmailsFromGmail(credentials, data.applications, existingIds),
            25_000,
            "Gmail watch"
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

    result.summary = buildRunSummary(breakdown, settings.minMatchScore);
    result.skipBreakdown = { ...breakdown };

    const zeroApplyHint =
      result.applied.length === 0
        ? breakdown.eligible === 0 && breakdown.alreadyTracked > 0
          ? " No new roles — matching listings were already tracked."
          : breakdown.listingsFetched === 0
            ? " No live listings fetched (check network / try Demo mode)."
            : breakdown.matchedFilters === 0
              ? " Filters (US-only, titles, work mode, min match %) rejected every listing."
              : breakdown.skippedDayCap
                ? " Daily apply cap blocked new applies."
                : breakdown.skippedNoResume
                  ? " Add a resume in Settings to apply."
                  : ""
        : "";

    const runNote = notify(
      "automation",
      result.applied.length === 0
        ? "Automation finished — 0 new applies"
        : "Automation run finished",
      `${result.summary}.${zeroApplyHint} Drafted ${result.emailsDrafted} email(s); sent ${result.emailsReplied}.`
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

  if (!result.summary) {
    result.summary = buildRunSummary(breakdown, 0);
  }
  return result;
}

export async function respondToEmail(
  emailId: string,
  options?: { send?: boolean; customBody?: string }
): Promise<EmailMessage | null> {
  let updated: EmailMessage | null = null;
  let refuseNoReply = false;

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
      if (credentials) {
        const to = extractEmailAddress(email.from);
        if (to && !isNoReplyAddress(to)) {
          await sendGmailReply({
            credentials,
            to,
            subject: email.subject,
            body: draft,
          });
        } else if (to && isNoReplyAddress(to)) {
          refuseNoReply = true;
        }
      }
      if (!refuseNoReply) {
        updated = applyReply(email, draft, true);
        if (app) {
          if (app.status === "awaiting_response") app.status = "interview";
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
    }

    const idx = data.emails.findIndex((e) => e.id === emailId);
    if (idx >= 0) data.emails[idx] = updated;

    return data;
  });

  if (refuseNoReply) {
    throw new Error(
      "This sender looks like a no-reply address — replies would bounce. Draft saved only."
    );
  }

  return updated;
}
