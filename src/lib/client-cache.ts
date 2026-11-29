import { mergeAppData } from "./merge-state";
import type { AppData } from "./types";

export const CLIENT_CACHE_KEY = "applypilot:app-data:v1";
export { mergeAppData, mergeAppliedIntoData, unionById } from "./merge-state";

const SEED_EMAIL = "alex.rivera@example.com";
const SEED_NAME = "Alex Rivera";
const SEED_RESUME_SNIPPET = "Alex Rivera — Full Stack Engineer";

type CacheEnvelope = {
  savedAt: string;
  data: AppData;
};

/** True when this payload is still the demo Alex Rivera persona (ignore savedAt). */
export function isSeedLike(data: AppData | null | undefined): boolean {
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

  // Any real user signal beats seed identity — even if automation stamped savedAt.
  if (hasGmail || hasApps || hasCustomResume) return false;

  const looksLikeSeedName =
    (fullName === SEED_NAME || !fullName?.trim()) &&
    (email === SEED_EMAIL || !email?.trim());

  // Stamped savedAt on Alex Rivera after a cold-start automation must NOT count
  // as user data — that was the bug that wiped localStorage on Vercel.
  return looksLikeSeedName;
}

export function hasUserOwnedData(data: AppData | null | undefined): boolean {
  return Boolean(data && !isSeedLike(data));
}

export function readClientCache(): AppData | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CLIENT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope | AppData;
    if ("data" in parsed && parsed.data) return parsed.data as AppData;
    if ("profile" in parsed && "settings" in parsed) return parsed as AppData;
    return null;
  } catch {
    return null;
  }
}

export function writeClientCache(data: AppData): void {
  if (typeof window === "undefined") return;
  try {
    const savedAt = data.savedAt ?? new Date().toISOString();
    const envelope: CacheEnvelope = {
      savedAt,
      data: { ...data, savedAt },
    };
    window.localStorage.setItem(CLIENT_CACHE_KEY, JSON.stringify(envelope));
  } catch {
    // Quota or private mode — ignore; server path still works when durable.
  }
}

export function clearClientCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CLIENT_CACHE_KEY);
  } catch {
    // ignore
  }
}

function richness(data: AppData): number {
  let score = 0;
  if (!isSeedLike(data)) score += 100;
  if (data.profile.email && data.profile.email !== SEED_EMAIL) score += 40;
  if (data.profile.fullName && data.profile.fullName !== SEED_NAME) score += 20;
  if (data.settings?.gmailUser?.trim()) score += 30;
  if (data.settings?.gmailAppPassword?.trim()) score += 20;
  if (data.profile.resumeUploadedAt) score += 25;
  if (
    data.profile.resumeText?.trim() &&
    !data.profile.resumeText.includes(SEED_RESUME_SNIPPET)
  ) {
    score += 25;
  }
  score += Math.min(data.applications?.length ?? 0, 50);
  score += Math.min(data.emails?.length ?? 0, 20);
  return score;
}

/**
 * Prefer browser cache when the server returned empty/seed or older data.
 * Never prefer local solely because it has Gmail credentials when the server
 * has a strictly newer savedAt with more applications — callers should merge.
 */
export function shouldPreferClientCache(server: AppData, local: AppData): boolean {
  if (isSeedLike(local)) return false;
  if (isSeedLike(server)) return true;

  const serverAt = Date.parse(server.savedAt ?? "") || 0;
  const localAt = Date.parse(local.savedAt ?? "") || 0;
  const serverApps = server.applications?.length ?? 0;
  const localApps = local.applications?.length ?? 0;

  // Newer server with at least as many apps always wins the "prefer local?" test.
  // Callers still merge so Gmail credentials from local are not lost.
  if (serverAt > localAt + 1000 && serverApps >= localApps) return false;

  const localScore = richness(local);
  const serverScore = richness(server);
  if (localScore > serverScore + 10 && localAt >= serverAt - 1000) return true;

  if (localAt > serverAt + 1000 && localApps >= serverApps) return true;

  // Same seed identity on server but local has user credentials / resume.
  if (
    server.profile.email === SEED_EMAIL &&
    local.profile.email !== SEED_EMAIL
  ) {
    return true;
  }

  return false;
}

/** Reconcile server + local: always union applications; never drop the larger set. */
export function reconcileClientAndServer(
  server: AppData,
  local: AppData | null
): AppData {
  if (!local) return server;
  if (isSeedLike(local) && !isSeedLike(server)) return server;
  if (isSeedLike(server) && hasUserOwnedData(local)) {
    // Still merge so any server-side apps from a parallel instance aren't lost.
    return mergeAppData(local, server);
  }
  return mergeAppData(server, local);
}
