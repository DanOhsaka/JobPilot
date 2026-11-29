/**
 * Simulates: save user profile → server returns stamped Alex Rivera seed →
 * client must keep user data (the Vercel hard-refresh failure mode).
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

function shouldPreferClientCache(server, local) {
  if (isSeedLike(local)) return false;
  if (isSeedLike(server)) return true;
  const serverAt = Date.parse(server.savedAt ?? "") || 0;
  const localAt = Date.parse(local.savedAt ?? "") || 0;
  if (localAt > serverAt + 1000) return true;
  if (server.profile.email === SEED_EMAIL && local.profile.email !== SEED_EMAIL) {
    return true;
  }
  return false;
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
  applications: [{ id: "1" }],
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

// After "refresh", UI must keep local — never replace with seed
function resolveAfterRefresh(server, local) {
  if (local && shouldPreferClientCache(server, local)) return local;
  if (isSeedLike(server) && local && !isSeedLike(local)) return local;
  return server;
}

const shown = resolveAfterRefresh(stampedSeedServer, userLocal);
assert.equal(shown.profile.fullName, "Chukwuebuka Umeh");
assert.equal(shown.settings.gmailUser, "umehchukwuebuka@gmail.com");
assert.equal(shown.applications.length, 1);

console.log("verify-persistence: OK");
