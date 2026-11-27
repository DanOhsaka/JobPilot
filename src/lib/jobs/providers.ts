import { createHash } from "crypto";
import type { JobListing } from "../types";

type RawJob = {
  title: string;
  company: string;
  location: string;
  remote: boolean;
  url: string;
  description: string;
  tags?: string[];
  salary?: string;
  source: string;
  postedAt?: string;
};

function idFor(source: string, url: string, title: string, company: string): string {
  const hash = createHash("sha1")
    .update(`${source}|${url}|${title}|${company}`)
    .digest("hex")
    .slice(0, 12);
  return `${source}-${hash}`;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function toListing(raw: RawJob): JobListing {
  const requirements = (raw.tags ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12);

  return {
    id: idFor(raw.source, raw.url, raw.title, raw.company),
    title: raw.title.trim(),
    company: raw.company.trim(),
    location: raw.location.trim() || (raw.remote ? "Remote" : "Unknown"),
    remote: raw.remote,
    salary: raw.salary,
    source: raw.source,
    url: raw.url,
    description: raw.description.slice(0, 1200),
    requirements,
    postedAt: raw.postedAt || new Date().toISOString(),
    matchScore: 50,
  };
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "User-Agent": "JobPilot/1.0 (personal job search assistant)",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

async function fromRemotive(query: string): Promise<JobListing[]> {
  const url = `https://remotive.com/api/remote-jobs?limit=50${
    query ? `&search=${encodeURIComponent(query)}` : ""
  }`;
  const data = (await fetchJson(url)) as {
    jobs?: Array<{
      id: number;
      url: string;
      title: string;
      company_name: string;
      candidate_required_location?: string;
      description?: string;
      salary?: string;
      tags?: string[];
      publication_date?: string;
    }>;
  };

  return (data.jobs ?? []).map((job) =>
    toListing({
      title: job.title,
      company: job.company_name,
      location: job.candidate_required_location || "Remote",
      remote: true,
      url: job.url,
      description: stripHtml(job.description || ""),
      tags: job.tags,
      salary: job.salary || undefined,
      source: "remotive",
      postedAt: job.publication_date,
    })
  );
}

async function fromArbeitnow(query: string): Promise<JobListing[]> {
  const url = `https://www.arbeitnow.com/api/job-board-api${
    query ? `?search=${encodeURIComponent(query)}` : ""
  }`;
  const data = (await fetchJson(url)) as {
    data?: Array<{
      slug: string;
      url: string;
      title: string;
      company_name: string;
      location?: string;
      remote?: boolean;
      description?: string;
      tags?: string[];
      created_at?: number;
    }>;
  };

  return (data.data ?? []).slice(0, 50).map((job) =>
    toListing({
      title: job.title,
      company: job.company_name,
      location: job.location || (job.remote ? "Remote" : "Unknown"),
      remote: Boolean(job.remote),
      url: job.url,
      description: stripHtml(job.description || ""),
      tags: job.tags,
      source: "arbeitnow",
      postedAt: job.created_at
        ? new Date(job.created_at * 1000).toISOString()
        : undefined,
    })
  );
}

async function fromRemoteOk(query: string): Promise<JobListing[]> {
  const data = (await fetchJson("https://remoteok.com/api")) as Array<Record<string, unknown>>;
  const rows = Array.isArray(data) ? data : [];
  const q = query.toLowerCase();

  return rows
    .filter((row) => typeof row.id !== "undefined" && row.position)
    .map((row) => {
      const title = String(row.position ?? "");
      const company = String(row.company ?? "Unknown");
      const tags = Array.isArray(row.tags) ? row.tags.map(String) : [];
      const description = stripHtml(String(row.description ?? ""));
      const location = String(row.location ?? "Remote");
      const applyUrl = String(row.apply_url || row.url || "");
      return toListing({
        title,
        company,
        location,
        remote: true,
        url: applyUrl.startsWith("http")
          ? applyUrl
          : `https://remoteok.com/remote-jobs/${row.id}`,
        description,
        tags,
        salary: row.salary_min ? `$${row.salary_min}+` : undefined,
        source: "remoteok",
        postedAt: row.date ? String(row.date) : undefined,
      });
    })
    .filter((job) => {
      if (!q) return true;
      const hay = `${job.title} ${job.company} ${job.description}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, 50);
}

function buildSearchQueries(
  preferredTitles: string[],
  preferNewGrad: boolean,
  query?: string,
  usOnly?: boolean
): string[] {
  if (query?.trim()) return [query.trim()];
  const titles = (preferredTitles.length ? preferredTitles : ["software engineer"])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 4);
  const primary = titles[0] || "software engineer";
  const base = preferNewGrad
    ? [
        `${primary} junior`,
        "new grad software engineer",
        "entry level software engineer",
        "junior developer",
        ...titles.slice(0, 2),
      ]
    : [primary, ...titles.slice(1, 3)];
  if (usOnly) {
    base.push("software engineer usa", "software engineer united states");
  }
  return Array.from(new Set(base));
}

export async function fetchLiveJobs(options: {
  preferredTitles: string[];
  preferNewGrad: boolean;
  query?: string;
  /** When true, skip EU-heavy Arbeitnow and bias queries toward US boards. */
  usOnly?: boolean;
}): Promise<JobListing[]> {
  const usOnly = options.usOnly !== false;
  const queries = buildSearchQueries(
    options.preferredTitles,
    options.preferNewGrad,
    options.query,
    usOnly
  );

  const tasks = queries.flatMap((query) => {
    const boardFetches = [fromRemotive(query), fromRemoteOk(query)];
    // Arbeitnow is EU-heavy (Berlin etc.) — skip when US-only is on.
    if (!usOnly) boardFetches.push(fromArbeitnow(query));
    return boardFetches;
  });

  const results = await Promise.allSettled(tasks);

  const jobs: JobListing[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") jobs.push(...result.value);
  }

  // Deduplicate by company+title
  const seen = new Set<string>();
  const unique: JobListing[] = [];
  for (const job of jobs) {
    const key = `${job.company.toLowerCase()}|${job.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(job);
  }

  return unique;
}
