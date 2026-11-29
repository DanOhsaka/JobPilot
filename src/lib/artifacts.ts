import { promises as fs } from "fs";
import path from "path";
import type { Application, ApplicationArtifact, AppData } from "./types";

export const ARTIFACT_CSV_HEADERS = [
  "timestamp",
  "application_id",
  "job_id",
  "title",
  "company",
  "url",
  "cover_letter",
  "tailored_resume",
  "resume_excerpt",
  "resume_file",
] as const;

function isServerless(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function resolveArtifactsDir(): string {
  if (isServerless()) {
    return path.join("/tmp", "applypilot");
  }
  return path.join(process.cwd(), "data");
}

export function resolveArtifactsCsvPath(): string {
  return path.join(resolveArtifactsDir(), "applications-artifacts.csv");
}

function csvEscape(value: string): string {
  const normalized = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (/[",\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function artifactFromApplication(
  application: Application,
  tailoredResume: string
): ApplicationArtifact {
  return {
    applicationId: application.id,
    jobId: application.jobId,
    title: application.title,
    company: application.company,
    url: application.url,
    appliedAt: application.appliedAt || application.updatedAt,
    coverLetter: application.coverLetter || "",
    tailoredResume,
    resumeExcerpt: application.resumeExcerpt || "",
    resumeFileName: application.resumeFileName,
  };
}

export function artifactToCsvRow(artifact: ApplicationArtifact): string {
  const cells = [
    artifact.appliedAt,
    artifact.applicationId,
    artifact.jobId,
    artifact.title,
    artifact.company,
    artifact.url,
    artifact.coverLetter,
    artifact.tailoredResume,
    artifact.resumeExcerpt,
    artifact.resumeFileName || "",
  ];
  return cells.map((c) => csvEscape(String(c ?? ""))).join(",");
}

export function artifactsToCsv(artifacts: ApplicationArtifact[]): string {
  const lines = [ARTIFACT_CSV_HEADERS.join(",")];
  for (const artifact of artifacts) {
    lines.push(artifactToCsvRow(artifact));
  }
  return `${lines.join("\n")}\n`;
}

/** Append one row to data/applications-artifacts.csv (local) or /tmp on Vercel. */
export async function appendApplicationArtifact(
  artifact: ApplicationArtifact
): Promise<{ csvPath: string; wroteDisk: boolean }> {
  const csvPath = resolveArtifactsCsvPath();
  const row = artifactToCsvRow(artifact);
  let wroteDisk = false;
  try {
    await fs.mkdir(path.dirname(csvPath), { recursive: true });
    let needsHeader = true;
    try {
      const existing = await fs.readFile(csvPath, "utf8");
      needsHeader = existing.trim().length === 0;
    } catch {
      needsHeader = true;
    }
    const chunk = needsHeader
      ? `${ARTIFACT_CSV_HEADERS.join(",")}\n${row}\n`
      : `${row}\n`;
    await fs.appendFile(csvPath, chunk, "utf8");
    wroteDisk = true;
  } catch (error) {
    console.warn("Could not append application artifact CSV", error);
  }
  return { csvPath, wroteDisk };
}

export function upsertArtifactInStore(
  data: AppData,
  artifact: ApplicationArtifact
): void {
  if (!data.artifacts) data.artifacts = [];
  const idx = data.artifacts.findIndex(
    (a) => a.applicationId === artifact.applicationId
  );
  if (idx >= 0) data.artifacts[idx] = artifact;
  else data.artifacts.unshift(artifact);
  data.artifacts = data.artifacts.slice(0, 500);
}

/**
 * Prefer in-memory/store artifacts (works on Vercel), fall back to reading the
 * on-disk CSV when the store is empty (local runs that only wrote the file).
 */
export async function buildArtifactsCsvExport(
  data: AppData
): Promise<string> {
  if (data.artifacts && data.artifacts.length > 0) {
    return artifactsToCsv(data.artifacts);
  }

  const csvPath = resolveArtifactsCsvPath();
  try {
    const raw = await fs.readFile(csvPath, "utf8");
    if (raw.trim()) return raw.endsWith("\n") ? raw : `${raw}\n`;
  } catch {
    // ignore
  }

  // Rebuild from applications if neither store nor disk has rows yet
  const rebuilt: ApplicationArtifact[] = data.applications
    .filter((a) => a.appliedAt || a.coverLetter)
    .map((a) =>
      artifactFromApplication(a, a.resumeExcerpt || a.resumeVersion || "")
    );
  return artifactsToCsv(rebuilt);
}
