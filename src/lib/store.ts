import { promises as fs } from "fs";
import path from "path";
import { createDefaultData } from "./seed";
import type { AppData } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "store.json");

let writeQueue: Promise<void> = Promise.resolve();

async function ensureStore(): Promise<AppData> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    return JSON.parse(raw) as AppData;
  } catch {
    const data = createDefaultData();
    await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
    return data;
  }
}

export async function readStore(): Promise<AppData> {
  return ensureStore();
}

export async function writeStore(data: AppData): Promise<AppData> {
  writeQueue = writeQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmp, DATA_FILE);
  });
  await writeQueue;
  return data;
}

export async function updateStore(
  updater: (data: AppData) => AppData | Promise<AppData>
): Promise<AppData> {
  const current = await readStore();
  const next = await updater(structuredClone(current));
  return writeStore(next);
}
