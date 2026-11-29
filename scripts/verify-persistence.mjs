/**
 * Simulates: save user profile → server returns stamped Alex Rivera seed →
 * client must keep user data (the Vercel hard-refresh failure mode).
 *
 * Also: older local cache (Vultr only) must not wipe a newer server run that
 * added Wrapbook — merge unions applications by id and prefers max(savedAt).
 */
import assert from "node:assert/strict";

const SEED_EMAIL = "alex.rivera@example.com";
const SEED_NAME = "Alex Rivera";
const SEED_RESUME_SNIPPET = "Alex Rivera — Full Stack Engineer";

function isSeedLike(data) {
  if (!data?.profile) return true;
  const { fullName, email, resumeText, resumeUploadedAt, resumeFileName } =
    data.profile;
  const hasGmail = Boolean(
    data.settings?.gmailUser?.trim() || data.settings?.gmailAppPassword?.trim()
  );
  const hasApps = (data.applications?.length ?? 0) > 0;
  const resume = (resumeText ?? "").trim();
  const hasCustomResume =
    Boolean(resumeUploadedAt) ||
    Boolean(resumeFileName && !/alex|seed|demo/i.test(resumeFileName)) ||
    Boolean(resume && !resume.includes(SEED_RESUME_SNIPPET));
  if (hasGmail || hasApps || hasCustomResume) return false;
  const looksLikeSeedName =
    (fullName === SEED_NAME || !fullName?.trim()) &&
    (email === SEED_EMAIL || !email?.trim());
  return looksLikeSeedName;
}

function ts(value) {
  return Date.parse(value ?? "") || 0;
}

function unionById(left, right, getAt) {
  const map = new Map();
  for (const item of left ?? []) map.set(item.id, item);
  for (const item of right ?? []) {
    const prev = map.get(item.id);
    if (!prev || getAt(item) >= getAt(prev)) map.set(item.id, item);
  }
  return Array.from(map.values());
}

function pickString(...candidates) {
  for (const c of candidates) {
    if (c?.trim()) return c;
  }
  return undefined;
}

function isSeedProfile(profile) {
  if (!profile) return true;
  const resume = (profile.resumeText ?? "").trim();
  const hasCustomResume =
    Boolean(profile.resumeUploadedAt) ||
    Boolean(profile.resumeFileName && !/alex|seed|demo/i.test(profile.resumeFileName)) ||
    Boolean(resume && !resume.includes(SEED_RESUME_SNIPPET));
  if (hasCustomResume) return false;
  return (
    (profile.fullName === SEED_NAME || !profile.fullName?.trim()) &&
    (profile.email === SEED_EMAIL || !profile.email?.trim())
  );
}

function mergeAppData(a, b) {
  const aAt = ts(a.savedAt);
  const bAt = ts(b.savedAt);
  const preferB = bAt > aAt;
  const applications = unionById(
    a.applications,
    b.applications,
    (app) => ts(app.updatedAt)
  );
  const settingsBase = preferB
    ? { ...a.settings, ...b.settings }
    : { ...b.settings, ...a.settings };
  const settings = {
    ...settingsBase,
    gmailUser: pickString(b.settings?.gmailUser, a.settings?.gmailUser),
    gmailAppPassword: pickString(
      b.settings?.gmailAppPassword,
      a.settings?.gmailAppPassword
    ),
  };
  const aSeed = isSeedProfile(a.profile);
  const bSeed = isSeedProfile(b.profile);
  let profile;
  if (aSeed && !bSeed) profile = { ...a.profile, ...b.profile };
  else if (bSeed && !aSeed) profile = { ...b.profile, ...a.profile };
  else profile = preferB ? { ...a.profile, ...b.profile } : { ...b.profile, ...a.profile };
  return {
    profile,
    settings,
    applications,
    emails: unionById(a.emails, b.emails, (e) => ts(e.receivedAt)),
    notifications: unionById(a.notifications, b.notifications, (n) => ts(n.createdAt)),
    jobs: a.jobs || b.jobs || [],
    savedAt: new Date(Math.max(aAt, bAt, Date.now())).toISOString(),
  };
}

function shouldPreferClientCache(server, local) {
  if (isSeedLike(local)) return false;
  if (isSeedLike(server)) return true;
  const serverAt = Date.parse(server.savedAt ?? "") || 0;
  const localAt = Date.parse(local.savedAt ?? "") || 0;
  const serverApps = server.applications?.length ?? 0;
  const localApps = local.applications?.length ?? 0;
  if (serverAt > localAt + 1000 && serverApps >= localApps) return false;
  if (localAt > serverAt + 1000 && localApps >= serverApps) return true;
  if (server.profile.email === SEED_EMAIL && local.profile.email !== SEED_EMAIL) {
    return true;
  }
  return false;
}

function reconcileClientAndServer(server, local) {
  if (!local) return server;
  if (isSeedLike(local) && !isSeedLike(server)) return server;
  if (isSeedLike(server) && !isSeedLike(local)) {
    return mergeAppData(local, server);
  }
  return mergeAppData(server, local);
}

const userLocal = {
  profile: {
    fullName: "Chukwuebuka Umeh",
    email: "umehchukwuebuka@gmail.com",
    resumeText: "Chukwuebuka Umeh — Software Engineer\n\nBuilt real systems.",
    resumeFileName: "Chukwuebuka_Resume.pdf",
    resumeUploadedAt: "2026-11-28T12:00:00.000Z",
  },
  settings: {
    gmailUser: "umehchukwuebuka@gmail.com",
    gmailAppPassword: "abcd efgh ijkl mnop",
  },
  applications: [{ id: "1", updatedAt: "2026-11-28T12:00:00.000Z", company: "Vultr" }],
  emails: [],
  savedAt: "2026-11-28T12:05:00.000Z",
};

// Live bug: automation stamped seed savedAt to "now"
const stampedSeedServer = {
  profile: {
    fullName: "Alex Rivera",
    email: "alex.rivera@example.com",
    resumeText:
      "Alex Rivera — Full Stack Engineer\n\nExperience building product dashboards.",
  },
  settings: { autoSearch: true },
  applications: [],
  emails: [],
  savedAt: "2026-11-29T05:35:11.086Z",
  lastAutomationRun: "2026-11-29T05:30:21.767Z",
};

assert.equal(isSeedLike(userLocal), false, "user data is not seed");
assert.equal(isSeedLike(stampedSeedServer), true, "stamped Alex Rivera is still seed");
assert.equal(
  shouldPreferClientCache(stampedSeedServer, userLocal),
  true,
  "local user must win over stamped seed"
);

function resolveAfterRefresh(server, local) {
  return reconcileClientAndServer(server, local);
}

const shown = resolveAfterRefresh(stampedSeedServer, userLocal);
assert.equal(shown.profile.fullName, "Chukwuebuka Umeh");
assert.equal(shown.settings.gmailUser, "umehchukwuebuka@gmail.com");
assert.equal(shown.applications.length, 1);

// --- Wrapbook regression: older local (Vultr) must not drop newer server app ---
const localVultrOnly = {
  profile: userLocal.profile,
  settings: userLocal.settings,
  applications: [
    {
      id: "vultr",
      company: "Vultr",
      title: "Senior Software Engineer, Cloud Networking",
      updatedAt: "2026-11-28T23:43:00.000Z",
    },
  ],
  emails: [],
  notifications: [],
  jobs: [],
  savedAt: "2026-11-28T23:50:00.000Z",
};

const serverWithWrapbook = {
  profile: {
    fullName: "Alex Rivera",
    email: "alex.rivera@example.com",
    resumeText: "user resume",
  },
  settings: { autoSearch: true, autoApply: true },
  applications: [
    {
      id: "vultr",
      company: "Vultr",
      title: "Senior Software Engineer, Cloud Networking",
      updatedAt: "2026-11-28T23:43:00.000Z",
    },
    {
      id: "wrapbook",
      company: "Wrapbook",
      title: "Senior Software Engineer II, Applied AI",
      updatedAt: "2026-11-29T06:40:00.000Z",
      confirmationId: "CONF-1SOI1C",
    },
  ],
  emails: [],
  notifications: [
    {
      id: "n1",
      type: "application_submitted",
      title: "Applied to Senior Software Engineer II, Applied AI",
      body: "Submitted to Wrapbook…",
      createdAt: "2026-11-29T06:40:00.000Z",
      read: false,
    },
  ],
  jobs: [],
  savedAt: "2026-11-29T06:40:05.000Z",
};

assert.equal(
  shouldPreferClientCache(serverWithWrapbook, localVultrOnly),
  false,
  "must NOT prefer older smaller local over newer server with Wrapbook"
);

const merged = reconcileClientAndServer(serverWithWrapbook, localVultrOnly);
assert.equal(merged.applications.length, 2, "union keeps Vultr + Wrapbook");
assert.ok(
  merged.applications.some((a) => a.company === "Wrapbook"),
  "Wrapbook present after merge"
);
assert.ok(
  merged.applications.some((a) => a.company === "Vultr"),
  "Vultr present after merge"
);
assert.equal(
  merged.settings.gmailUser,
  "umehchukwuebuka@gmail.com",
  "Gmail credentials from local survive merge"
);

// PUT restore of older local against richer server must still keep Wrapbook
const afterPut = mergeAppData(serverWithWrapbook, localVultrOnly);
assert.equal(afterPut.applications.length, 2, "PUT merge does not shrink apps");

console.log("verify-persistence: OK");
