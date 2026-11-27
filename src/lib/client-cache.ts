import type { AppData } from "./types";

export const CLIENT_CACHE_KEY = "applypilot:app-data:v1";

const SEED_EMAIL = "alex.rivera@example.com";
const SEED_NAME = "Alex Rivera";

type CacheEnvelope = {
  savedAt: string;
  data: AppData;
};

export function isSeedLike(data: AppData | null | undefined): boolean {
  if (!data?.profile) return true;
  // Any explicit save stamps savedAt > epoch — treat as real user data.
  const savedAt = Date.parse(data.savedAt ?? "") || 0;
  if (savedAt > 0) return false;

  const { fullName, email, resumeText, resumeUploadedAt } = data.profile;
  const hasGmail = Boolean(data.settings?.gmailUser || data.settings?.gmailAppPassword);
  const hasApps = (data.applications?.length ?? 0) > 0;
  const hasResume =
    Boolean(resumeUploadedAt) ||
    Boolean(
      resumeText &&
        resumeText.trim() &&
        !resumeText.includes("Alex Rivera — Full Stack Engineer")
    );
  const looksLikeSeedName = fullName === SEED_NAME && email === SEED_EMAIL;
  if (!looksLikeSeedName) return false;
  return !hasGmail && !hasApps && !hasResume;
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

/** Prefer browser cache when the server returned empty/seed or older data. */
export function shouldPreferClientCache(server: AppData, local: AppData): boolean {
  if (isSeedLike(local)) return false;
  if (isSeedLike(server)) return true;

  const serverAt = Date.parse(server.savedAt ?? "") || 0;
  const localAt = Date.parse(local.savedAt ?? "") || 0;
  if (localAt > serverAt + 1000) return true;

  // Same seed identity on server but local has user credentials / resume.
  if (
    server.profile.email === SEED_EMAIL &&
    local.profile.email !== SEED_EMAIL
  ) {
    return true;
  }

  return false;
}
