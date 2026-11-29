import type {
  AppData,
  Application,
  ApplicationArtifact,
  AppNotification,
  AutomationSettings,
  EmailMessage,
  UserProfile,
} from "./types";

function ts(value?: string): number {
  return Date.parse(value ?? "") || 0;
}

function preferNewerBy<T>(
  a: T | undefined,
  b: T | undefined,
  getAt: (item: T) => number
): T | undefined {
  if (!a) return b;
  if (!b) return a;
  return getAt(b) > getAt(a) ? b : a;
}

/** Union by id; when both exist, keep the newer record. */
export function unionById<T extends { id: string }>(
  left: T[] | undefined,
  right: T[] | undefined,
  getAt: (item: T) => number
): T[] {
  const map = new Map<string, T>();
  for (const item of left ?? []) map.set(item.id, item);
  for (const item of right ?? []) {
    const prev = map.get(item.id);
    if (!prev || getAt(item) >= getAt(prev)) map.set(item.id, item);
  }
  return Array.from(map.values());
}

function unionArtifacts(
  left: ApplicationArtifact[] | undefined,
  right: ApplicationArtifact[] | undefined
): ApplicationArtifact[] {
  const map = new Map<string, ApplicationArtifact>();
  for (const item of left ?? []) map.set(item.applicationId, item);
  for (const item of right ?? []) {
    const prev = map.get(item.applicationId);
    if (!prev || ts(item.appliedAt) >= ts(prev.appliedAt)) {
      map.set(item.applicationId, item);
    }
  }
  return Array.from(map.values()).slice(0, 500);
}

function pickString(...candidates: Array<string | undefined>): string | undefined {
  for (const c of candidates) {
    if (c?.trim()) return c;
  }
  return undefined;
}

function mergeSettings(
  a: AutomationSettings,
  b: AutomationSettings,
  preferB: boolean
): AutomationSettings {
  const base = preferB ? { ...a, ...b } : { ...b, ...a };
  return {
    ...base,
    gmailUser: pickString(b.gmailUser, a.gmailUser) ?? base.gmailUser,
    gmailAppPassword:
      pickString(b.gmailAppPassword, a.gmailAppPassword) ?? base.gmailAppPassword,
  };
}

const SEED_EMAIL = "alex.rivera@example.com";
const SEED_NAME = "Alex Rivera";
const SEED_RESUME_SNIPPET = "Alex Rivera — Full Stack Engineer";

function isSeedProfile(profile: UserProfile | undefined): boolean {
  if (!profile) return true;
  const resume = (profile.resumeText ?? "").trim();
  const hasCustomResume =
    Boolean(profile.resumeUploadedAt) ||
    Boolean(
      profile.resumeFileName && !/alex|seed|demo/i.test(profile.resumeFileName)
    ) ||
    Boolean(resume && !resume.includes(SEED_RESUME_SNIPPET));
  if (hasCustomResume) return false;
  return (
    (profile.fullName === SEED_NAME || !profile.fullName?.trim()) &&
    (profile.email === SEED_EMAIL || !profile.email?.trim())
  );
}

function mergeProfile(a: UserProfile, b: UserProfile, preferB: boolean): UserProfile {
  // Never let stamped Alex Rivera overwrite a real user profile, even if the
  // seed payload carries a newer savedAt from a cold-start automation.
  const aSeed = isSeedProfile(a);
  const bSeed = isSeedProfile(b);
  let base: UserProfile;
  if (aSeed && !bSeed) base = { ...a, ...b };
  else if (bSeed && !aSeed) base = { ...b, ...a };
  else base = preferB ? { ...a, ...b } : { ...b, ...a };

  const aResume = (a.resumeText ?? "").trim();
  const bResume = (b.resumeText ?? "").trim();
  const aCustom = aResume && !aResume.includes(SEED_RESUME_SNIPPET);
  const bCustom = bResume && !bResume.includes(SEED_RESUME_SNIPPET);

  let resumeText = base.resumeText;
  let resumeFileName = base.resumeFileName;
  let resumeUploadedAt = base.resumeUploadedAt;

  if (bCustom && (!aCustom || ts(b.resumeUploadedAt) >= ts(a.resumeUploadedAt))) {
    resumeText = b.resumeText;
    resumeFileName = b.resumeFileName ?? resumeFileName;
    resumeUploadedAt = b.resumeUploadedAt ?? resumeUploadedAt;
  } else if (aCustom) {
    resumeText = a.resumeText;
    resumeFileName = a.resumeFileName ?? resumeFileName;
    resumeUploadedAt = a.resumeUploadedAt ?? resumeUploadedAt;
  }

  const email =
    pickString(
      aSeed ? undefined : a.email,
      bSeed ? undefined : b.email,
      b.email,
      a.email
    ) ?? base.email;
  const fullName =
    pickString(
      aSeed ? undefined : a.fullName,
      bSeed ? undefined : b.fullName,
      b.fullName,
      a.fullName
    ) ?? base.fullName;

  return {
    ...base,
    resumeText,
    resumeFileName,
    resumeUploadedAt,
    email,
    fullName,
  };
}

function sortApplications(apps: Application[]): Application[] {
  return [...apps].sort((x, y) => ts(y.updatedAt) - ts(x.updatedAt));
}

function sortEmails(emails: EmailMessage[]): EmailMessage[] {
  return [...emails].sort((x, y) => ts(y.receivedAt) - ts(x.receivedAt));
}

function sortNotifications(notes: AppNotification[]): AppNotification[] {
  return [...notes].sort((x, y) => ts(y.createdAt) - ts(x.createdAt));
}

/**
 * Merge two AppData snapshots so an older/smaller local cache can never wipe a
 * newer automation run (or vice versa). Applications/emails/notifications/jobs
 * are unioned by id; savedAt becomes max(a, b); Gmail credentials prefer any
 * non-empty value.
 */
export function mergeAppData(a: AppData, b: AppData): AppData {
  const aAt = ts(a.savedAt);
  const bAt = ts(b.savedAt);
  const preferB = bAt > aAt;

  const applications = sortApplications(
    unionById(a.applications, b.applications, (app) => ts(app.updatedAt))
  );
  const emails = sortEmails(
    unionById(a.emails, b.emails, (email) => ts(email.receivedAt))
  ).slice(0, 200);
  const notifications = sortNotifications(
    unionById(a.notifications, b.notifications, (n) => ts(n.createdAt))
  ).slice(0, 120);
  const jobs = unionById(a.jobs, b.jobs, (job) => ts(job.postedAt));

  const settings = mergeSettings(a.settings, b.settings, preferB);
  const profile = mergeProfile(a.profile, b.profile, preferB);

  const lastAutomationRun = preferNewerBy(
    a.lastAutomationRun,
    b.lastAutomationRun,
    (v) => ts(v)
  );
  const nextScheduledRun = preferB
    ? b.nextScheduledRun ?? a.nextScheduledRun
    : a.nextScheduledRun ?? b.nextScheduledRun;

  const dayKey = preferB
    ? b.applicationsDayKey ?? a.applicationsDayKey
    : a.applicationsDayKey ?? b.applicationsDayKey;
  const applicationsToday = Math.max(
    a.applicationsToday ?? 0,
    b.applicationsToday ?? 0
  );

  const savedAtMs = Math.max(aAt, bAt, Date.now());
  // Bump savedAt so the merged snapshot outranks either parent on the next poll.
  const savedAt = new Date(savedAtMs).toISOString();

  return {
    profile,
    settings,
    jobs,
    applications,
    emails,
    notifications,
    artifacts: unionArtifacts(a.artifacts, b.artifacts),
    lastAutomationRun,
    nextScheduledRun,
    applicationsDayKey: dayKey,
    applicationsToday,
    savedAt,
  };
}

/** Fold newly applied apps from an automation result into existing client state. */
export function mergeAppliedIntoData(
  current: AppData,
  applied: Application[],
  extras?: Partial<AppData>
): AppData {
  if (!applied.length && !extras) return current;
  const overlay: AppData = {
    ...current,
    ...extras,
    applications: applied.length
      ? sortApplications(
          unionById(current.applications, applied, (app) => ts(app.updatedAt))
        )
      : current.applications,
    savedAt: new Date().toISOString(),
  };
  return mergeAppData(current, overlay);
}
