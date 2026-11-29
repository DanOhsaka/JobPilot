import { promises as fs } from "fs";
import path from "path";
import { createDefaultData } from "./seed";
import type { AppData } from "./types";

type GlobalStore = {
  memory?: AppData;
  writeQueue: Promise<void>;
};

const globalKey = "__applypilot_store__";
const REMOTE_KEY = "applypilot:store";

function getGlobal(): GlobalStore {
  const g = globalThis as typeof globalThis & { [globalKey]?: GlobalStore };
  if (!g[globalKey]) {
    g[globalKey] = { writeQueue: Promise.resolve() };
  }
  return g[globalKey]!;
}

function isServerless(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function resolveDataFile(): string {
  // Vercel (and most serverless hosts) only allow writes under /tmp.
  if (isServerless()) {
    return path.join("/tmp", "applypilot", "store.json");
  }
  return path.join(process.cwd(), "data", "store.json");
}

/** Optional durable remote: Upstash Redis or Vercel KV (same REST API). */
function remoteConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (url && token) return { url: url.replace(/\/$/, ""), token };
  return null;
}

async function readFromRemote(): Promise<AppData | null> {
  const cfg = remoteConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/get/${encodeURIComponent(REMOTE_KEY)}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: string | null };
    if (!json.result) return null;
    const raw = typeof json.result === "string" ? json.result : JSON.stringify(json.result);
    return JSON.parse(raw) as AppData;
  } catch (error) {
    console.warn("Remote store read failed; falling back", error);
    return null;
  }
}

async function writeToRemote(data: AppData): Promise<boolean> {
  const cfg = remoteConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", REMOTE_KEY, JSON.stringify(data)]),
    });
    return res.ok;
  } catch (error) {
    console.warn("Remote store write failed; falling back", error);
    return false;
  }
}

async function readFromDisk(file: string): Promise<AppData | null> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw) as AppData;
  } catch {
    return null;
  }
}

async function writeToDisk(file: string, data: AppData): Promise<boolean> {
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/** Demo persona with no user credentials — keep savedAt at epoch for clients. */
function isDemoSeedPayload(data: AppData): boolean {
  const profile = data.profile;
  if (!profile) return true;
  if (profile.fullName !== "Alex Rivera") return false;
  if (profile.email !== "alex.rivera@example.com") return false;
  if (data.settings?.gmailUser || data.settings?.gmailAppPassword) return false;
  if ((data.applications?.length ?? 0) > 0) return false;
  if (profile.resumeUploadedAt) return false;
  const resume = (profile.resumeText ?? "").trim();
  return !resume || resume.includes("Alex Rivera — Full Stack Engineer");
}

function normalizeData(data: AppData): AppData {
  if (data.profile.preferNewGrad === undefined) data.profile.preferNewGrad = true;
  if (!data.profile.preferredTitles?.length) {
    data.profile.preferredTitles = [
      "Software Engineer",
      "Backend Engineer",
      "Frontend Engineer",
      "Full Stack Engineer",
      "SWE",
      "New Grad Software Engineer",
      "Automation Engineer",
    ];
  }
  if (!data.profile.workModes?.length) {
    data.profile.workModes = data.profile.remoteOnly
      ? ["remote"]
      : ["remote", "hybrid", "onsite"];
  }
  if (data.profile.requireFullTime === undefined) {
    data.profile.requireFullTime = true;
  }
  if (data.profile.usOnly === undefined) {
    data.profile.usOnly = true;
  }
  // Keep remoteOnly in sync with workModes for older callers
  data.profile.remoteOnly =
    data.profile.workModes.length === 1 && data.profile.workModes[0] === "remote";

  if (data.settings.minMatchScore > 95) data.settings.minMatchScore = 60;
  if (data.settings.minMatchScore < 0) data.settings.minMatchScore = 0;
  if (data.settings.maxApplicationsPerDay === undefined) {
    data.settings.maxApplicationsPerDay = 20;
  }
  if (data.settings.continuousEnabled === undefined) {
    data.settings.continuousEnabled = false;
  }
  if (data.settings.continuousIntervalMinutes === undefined) {
    data.settings.continuousIntervalMinutes = 30;
  }
  if (data.applicationsToday === undefined) data.applicationsToday = 0;
  if (!data.artifacts) data.artifacts = [];
  if (!data.savedAt) data.savedAt = new Date(0).toISOString();
  return data;
}

async function ensureStore(): Promise<AppData> {
  const g = getGlobal();
  if (g.memory) return structuredClone(g.memory);

  // Prefer durable remote (survives Vercel cold starts) when configured.
  const fromRemote = await readFromRemote();
  if (fromRemote) {
    g.memory = normalizeData(fromRemote);
    return structuredClone(g.memory);
  }

  const file = resolveDataFile();
  const fromDisk = await readFromDisk(file);
  if (fromDisk) {
    g.memory = normalizeData(fromDisk);
    return structuredClone(g.memory);
  }

  const data = createDefaultData();
  g.memory = data;
  await writeToDisk(file, data);
  // Best-effort remote seed so the first instance shares state.
  await writeToRemote(data);
  return structuredClone(data);
}

export async function readStore(): Promise<AppData> {
  return ensureStore();
}

export async function writeStore(
  data: AppData,
  opts?: { preserveSavedAt?: boolean }
): Promise<AppData> {
  const g = getGlobal();
  g.writeQueue = g.writeQueue.then(async () => {
    const keepEpoch =
      opts?.preserveSavedAt || isDemoSeedPayload(data);
    const stamped: AppData = {
      ...structuredClone(data),
      savedAt: keepEpoch
        ? data.savedAt && Date.parse(data.savedAt) === 0
          ? data.savedAt
          : new Date(0).toISOString()
        : new Date().toISOString(),
    };
    normalizeData(stamped);
    g.memory = stamped;
    await writeToRemote(stamped);
    await writeToDisk(resolveDataFile(), stamped);
  });
  await g.writeQueue;
  return structuredClone(g.memory!);
}

export async function updateStore(
  updater: (data: AppData) => AppData | Promise<AppData>
): Promise<AppData> {
  const current = await readStore();
  const next = await updater(structuredClone(current));
  return writeStore(next);
}

export function storeBackendInfo(): {
  serverless: boolean;
  remoteConfigured: boolean;
  dataFile: string;
} {
  return {
    serverless: isServerless(),
    remoteConfigured: Boolean(remoteConfig()),
    dataFile: resolveDataFile(),
  };
}
