import { promises as fs } from "fs";
import path from "path";
import { createDefaultData } from "./seed";
import type { AppData } from "./types";

type GlobalStore = {
  memory?: AppData;
  writeQueue: Promise<void>;
};

const globalKey = "__applypilot_store__";

function getGlobal(): GlobalStore {
  const g = globalThis as typeof globalThis & { [globalKey]?: GlobalStore };
  if (!g[globalKey]) {
    g[globalKey] = { writeQueue: Promise.resolve() };
  }
  return g[globalKey]!;
}

function resolveDataFile(): string {
  // Vercel (and most serverless hosts) only allow writes under /tmp.
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join("/tmp", "applypilot", "store.json");
  }
  return path.join(process.cwd(), "data", "store.json");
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

function normalizeData(data: AppData): AppData {
  if (data.profile.preferNewGrad === undefined) data.profile.preferNewGrad = true;
  if (data.settings.minMatchScore > 65) data.settings.minMatchScore = 55;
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
  return data;
}

async function ensureStore(): Promise<AppData> {
  const g = getGlobal();
  if (g.memory) return structuredClone(g.memory);

  const file = resolveDataFile();
  const fromDisk = await readFromDisk(file);
  if (fromDisk) {
    g.memory = normalizeData(fromDisk);
    return structuredClone(g.memory);
  }

  const data = createDefaultData();
  g.memory = data;
  await writeToDisk(file, data);
  return structuredClone(data);
}

export async function readStore(): Promise<AppData> {
  return ensureStore();
}

export async function writeStore(data: AppData): Promise<AppData> {
  const g = getGlobal();
  g.writeQueue = g.writeQueue.then(async () => {
    g.memory = structuredClone(data);
    await writeToDisk(resolveDataFile(), data);
  });
  await g.writeQueue;
  return structuredClone(data);
}

export async function updateStore(
  updater: (data: AppData) => AppData | Promise<AppData>
): Promise<AppData> {
  const current = await readStore();
  const next = await updater(structuredClone(current));
  return writeStore(next);
}
