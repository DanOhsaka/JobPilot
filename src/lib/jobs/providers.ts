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

export type ProviderFetchStats = {
  sourcesAttempted: number;
  sourcesSucceeded: number;
  sourceNames: string[];
  rawCount: number;
};

export type LiveJobsResult = {
  jobs: JobListing[];
  stats: ProviderFetchStats;
};

const FETCH_TIMEOUT_MS = 9_000;
const USER_AGENT = "JobPilot/1.0 (personal job search assistant)";

/** Public Greenhouse board tokens for major tech employers. */
const GREENHOUSE_BOARDS = [
  "airbnb",
  "datadog",
  "discord",
  "figma",
  "anthropic",
  "gitlab",
  "cloudflare",
  "twilio",
  "dropbox",
  "coinbase",
  "robinhood",
  "lyft",
  "pinterest",
  "reddit",
  "block",
  "stripe",
];

const GREENHOUSE_NAMES: Record<string, string> = {
  airbnb: "Airbnb",
  datadog: "Datadog",
  discord: "Discord",
  figma: "Figma",
  anthropic: "Anthropic",
  gitlab: "GitLab",
  cloudflare: "Cloudflare",
  twilio: "Twilio",
  dropbox: "Dropbox",
  coinbase: "Coinbase",
  robinhood: "Robinhood",
  lyft: "Lyft",
  pinterest: "Pinterest",
  reddit: "Reddit",
  block: "Block",
  stripe: "Stripe",
};

/** Public Lever company slugs known to expose JSON postings. */
const LEVER_COMPANIES = [
  "spotify",
  "palantir",
  "activecampaign",
  "wealthfront",
];

const LEVER_NAMES: Record<string, string> = {
  spotify: "Spotify",
  palantir: "Palantir",
  activecampaign: "ActiveCampaign",
  wealthfront: "Wealthfront",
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
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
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

function looksRemote(text: string): boolean {
  return /\b(remote|work[\s-]*from[\s-]*home|wfh|distributed|anywhere)\b/i.test(
    text
  );
}

function withTimeout<T>(promise: Promise<T>, ms = FETCH_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function fetchText(url: string, init?: RequestInit): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
      headers: {
        Accept: "application/json, application/rss+xml, text/xml, */*",
        "User-Agent": USER_AGENT,
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const text = await fetchText(url, init);
  return JSON.parse(text) as unknown;
}

function matchesQuery(job: JobListing, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${job.title} ${job.company} ${job.location} ${job.description} ${job.requirements.join(" ")}`.toLowerCase();
  const parts = q
    .split(/\s+or\s+|\s+/i)
    .map((p) => p.replace(/"/g, "").trim())
    .filter((p) => p.length > 2);
  if (!parts.length) return true;
  return parts.some((part) => hay.includes(part));
}

async function fromRemotive(query: string): Promise<JobListing[]> {
  const params = new URLSearchParams({ limit: "50", category: "software-dev" });
  if (query) params.set("search", query);
  const data = (await fetchJson(
    `https://remotive.com/api/remote-jobs?${params.toString()}`
  )) as {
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
      location: job.candidate_required_location || "Remote · USA preferred",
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
  // Prefer remote + US-biased search text; board is EU-heavy so we also
  // post-filter toward USA / Remote US signals when possible.
  const params = new URLSearchParams({ remote: "true" });
  const search = [query, "United States", "USA", "Remote US"]
    .filter(Boolean)
    .join(" ");
  params.set("search", search);

  const data = (await fetchJson(
    `https://www.arbeitnow.com/api/job-board-api?${params.toString()}`
  )) as {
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

  const usHint =
    /\b(united\s*states|u\.s\.a?\.?|usa|remote\s*us|america|new\s*york|san\s*francisco|seattle|austin|chicago|boston|denver|california|texas|washington)\b/i;

  return (data.data ?? [])
    .map((job) =>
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
    )
    .filter((job) => {
      const hay = `${job.location} ${job.description} ${job.title}`;
      // Keep US-leaning or ambiguous remote; drop obvious non-US cities later in search filters
      return usHint.test(hay) || (job.remote && !/\b(berlin|munich|münchen|amsterdam|london|paris|bangalore|india|germany|deutschland)\b/i.test(job.location));
    })
    .slice(0, 50);
}

async function fromRemoteOk(query: string): Promise<JobListing[]> {
  const data = (await fetchJson("https://remoteok.com/api")) as Array<
    Record<string, unknown>
  >;
  const rows = Array.isArray(data) ? data : [];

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
    .filter((job) => matchesQuery(job, query))
    .slice(0, 60);
}

async function fromJobicy(query: string): Promise<JobListing[]> {
  const params = new URLSearchParams({
    count: "50",
    geo: "usa",
    industry: "engineering",
  });
  if (query) params.set("tag", query.slice(0, 70));

  const data = (await fetchJson(
    `https://jobicy.com/api/jobs?${params.toString()}`
  )) as {
    jobs?: Array<{
      id?: number;
      url?: string;
      jobTitle?: string;
      companyName?: string;
      jobGeo?: string;
      jobExcerpt?: string;
      jobDescription?: string;
      jobType?: string[];
      jobIndustry?: string[];
      jobLevel?: string;
      pubDate?: string;
    }>;
  };

  return (data.jobs ?? []).map((job) => {
    const location = job.jobGeo || "Remote · USA";
    return toListing({
      title: job.jobTitle || "Software Engineer",
      company: job.companyName || "Unknown",
      location,
      remote: looksRemote(location) || /anywhere|usa|united states/i.test(location),
      url: job.url || `https://jobicy.com/jobs/${job.id ?? ""}`,
      description: stripHtml(job.jobDescription || job.jobExcerpt || ""),
      tags: [...(job.jobIndustry ?? []), ...(job.jobType ?? []), job.jobLevel ?? ""].filter(
        Boolean
      ) as string[],
      source: "jobicy",
      postedAt: job.pubDate,
    });
  });
}

async function fromHimalayas(query: string): Promise<JobListing[]> {
  const params = new URLSearchParams({
    q: query || "software engineer",
    country: "United States",
    exclude_worldwide: "true",
    employment_type: "Full Time",
    sort: "recent",
    page: "1",
  });

  const data = (await fetchJson(
    `https://himalayas.app/jobs/api/search?${params.toString()}`
  )) as {
    jobs?: Array<{
      title: string;
      excerpt?: string;
      description?: string;
      companyName: string;
      employmentType?: string;
      locationRestrictions?: string[];
      categories?: string[];
      seniority?: string[];
      applicationLink?: string;
      guid?: string;
      minSalary?: number | null;
      maxSalary?: number | null;
      currency?: string;
      pubDate?: number;
    }>;
  };

  return (data.jobs ?? []).map((job) => {
    const locs = job.locationRestrictions ?? [];
    const location = locs.length
      ? `Remote · ${locs.slice(0, 4).join(", ")}`
      : "Remote · United States";
    const salary =
      job.minSalary || job.maxSalary
        ? `${job.currency || "USD"} ${job.minSalary ?? "?"}${
            job.maxSalary ? `–${job.maxSalary}` : "+"
          }`
        : undefined;
    return toListing({
      title: job.title,
      company: job.companyName,
      location,
      remote: true,
      url: (job.applicationLink || job.guid || "").replace(/\?utm_source=api$/, ""),
      description: stripHtml(job.description || job.excerpt || ""),
      tags: [...(job.categories ?? []), ...(job.seniority ?? []), job.employmentType ?? ""].filter(
        Boolean
      ) as string[],
      salary,
      source: "himalayas",
      postedAt: job.pubDate ? new Date(job.pubDate * 1000).toISOString() : undefined,
    });
  });
}

async function fromWeWorkRemotely(query: string): Promise<JobListing[]> {
  const xml = await fetchText(
    "https://weworkremotely.com/categories/remote-programming-jobs.rss",
    { headers: { Accept: "application/rss+xml, application/xml, text/xml" } }
  );

  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const jobs: JobListing[] = [];

  for (const item of items) {
    const titleRaw = item.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const link = item.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() ?? "";
    const description = stripHtml(
      decodeXmlEntities(item.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ?? "")
    );
    const region =
      item.match(/<region>([\s\S]*?)<\/region>/i)?.[1]?.trim() || "Remote";
    const category =
      item.match(/<category>([\s\S]*?)<\/category>/i)?.[1]?.trim() || "";
    const pubDate = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1]?.trim();

    const decodedTitle = decodeXmlEntities(stripHtml(titleRaw));
    const [companyPart, ...titleParts] = decodedTitle.split(":");
    const company = (titleParts.length ? companyPart : "We Work Remotely").trim();
    const title = (titleParts.length ? titleParts.join(":") : decodedTitle).trim();
    if (!title || !link) continue;

    const listing = toListing({
      title,
      company,
      location: region || "Remote",
      remote: true,
      url: link,
      description,
      tags: category ? [category] : ["programming"],
      source: "weworkremotely",
      postedAt: pubDate ? new Date(pubDate).toISOString() : undefined,
    });
    if (matchesQuery(listing, query)) jobs.push(listing);
  }

  return jobs.slice(0, 50);
}

async function fromGreenhouseBoard(
  board: string,
  query: string
): Promise<JobListing[]> {
  const data = (await fetchJson(
    `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`
  )) as {
    jobs?: Array<{
      id: number;
      title: string;
      absolute_url: string;
      location?: { name?: string };
      updated_at?: string;
    }>;
  };

  const seHint =
    /\b(software|swe|sde|engineer|developer|full[\s-]*stack|front[\s-]*end|back[\s-]*end|platform|infrastructure|devops|sre|mobile|ios|android|ml|machine\s*learning|new\s*grad|university)\b/i;

  return (data.jobs ?? [])
    .filter((job) => seHint.test(job.title || ""))
    .map((job) => {
      const location = job.location?.name || "United States";
      const company = GREENHOUSE_NAMES[board] || board;
      return toListing({
        title: job.title,
        company,
        location,
        remote: looksRemote(location),
        url: job.absolute_url,
        description: `${job.title} at ${company}. Location: ${location}. Posted via Greenhouse.`,
        tags: ["greenhouse", board],
        source: "greenhouse",
        postedAt: job.updated_at,
      });
    })
    .filter((job) => matchesQuery(job, query))
    .slice(0, 40);
}

async function fromLeverCompany(
  company: string,
  query: string
): Promise<JobListing[]> {
  const data = (await fetchJson(
    `https://api.lever.co/v0/postings/${company}?mode=json`
  )) as Array<{
    text?: string;
    hostedUrl?: string;
    descriptionPlain?: string;
    description?: string;
    categories?: { location?: string; commitment?: string; team?: string };
    createdAt?: number;
  }>;

  if (!Array.isArray(data)) return [];

  const seHint =
    /\b(software|swe|sde|engineer|developer|full[\s-]*stack|front[\s-]*end|back[\s-]*end|platform|infrastructure|devops|sre|mobile|ios|android|ml|new\s*grad|university)\b/i;

  return data
    .filter((job) => seHint.test(job.text || ""))
    .map((job) => {
      const location = job.categories?.location || "United States";
      const companyName = LEVER_NAMES[company] || company;
      return toListing({
        title: job.text || "Software Engineer",
        company: companyName,
        location,
        remote: looksRemote(location),
        url: job.hostedUrl || `https://jobs.lever.co/${company}`,
        description: stripHtml(
          job.descriptionPlain ||
            job.description ||
            `${job.text} at ${companyName}`
        ),
        tags: [
          "lever",
          company,
          job.categories?.team ?? "",
          job.categories?.commitment ?? "",
        ].filter(Boolean),
        source: "lever",
        postedAt: job.createdAt
          ? new Date(job.createdAt).toISOString()
          : undefined,
      });
    })
    .filter((job) => matchesQuery(job, query))
    .slice(0, 40);
}

async function fromUsaJobs(query: string): Promise<JobListing[]> {
  const key = process.env.USAJOBS_API_KEY?.trim();
  const email =
    process.env.USAJOBS_USER_AGENT?.trim() ||
    process.env.USAJOBS_EMAIL?.trim() ||
    process.env.GMAIL_USER?.trim();
  if (!key || !email) return [];

  const params = new URLSearchParams({
    Keyword: query || "Software Engineer",
    ResultsPerPage: "40",
    LocationName: "United States",
    DatePosted: "30",
  });

  const data = (await fetchJson(
    `https://data.usajobs.gov/api/search?${params.toString()}`,
    {
      headers: {
        Host: "data.usajobs.gov",
        "User-Agent": email,
        "Authorization-Key": key,
      },
    }
  )) as {
    SearchResult?: {
      SearchResultItems?: Array<{
        MatchedObjectId?: string;
        MatchedObjectDescriptor?: {
          PositionTitle?: string;
          OrganizationName?: string;
          PositionURI?: string;
          PositionLocationDisplay?: string;
          UserArea?: { Details?: { JobSummary?: string } };
          PublicationStartDate?: string;
          PositionRemuneration?: Array<{ MinimumRange?: string; MaximumRange?: string }>;
        };
      }>;
    };
  };

  return (data.SearchResult?.SearchResultItems ?? []).map((item) => {
    const d = item.MatchedObjectDescriptor ?? {};
    const loc = d.PositionLocationDisplay || "United States";
    const pay = d.PositionRemuneration?.[0];
    const salary =
      pay?.MinimumRange || pay?.MaximumRange
        ? `$${pay.MinimumRange ?? "?"}–$${pay.MaximumRange ?? "?"}`
        : undefined;
    return toListing({
      title: d.PositionTitle || "Software Engineer",
      company: d.OrganizationName || "US Federal Government",
      location: loc,
      remote: looksRemote(loc),
      url: d.PositionURI || "https://www.usajobs.gov/",
      description: stripHtml(d.UserArea?.Details?.JobSummary || ""),
      tags: ["usajobs", "federal"],
      salary,
      source: "usajobs",
      postedAt: d.PublicationStartDate,
    });
  });
}

async function fromAdzuna(query: string): Promise<JobListing[]> {
  const appId = process.env.ADZUNA_APP_ID?.trim();
  const appKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!appId || !appKey) return [];

  const params = new URLSearchParams({
    app_id: appId,
    app_key: appKey,
    results_per_page: "40",
    what: query || "software engineer",
    what_or: "backend full stack new grad",
    where: "United States",
    content: "1",
  });

  const data = (await fetchJson(
    `https://api.adzuna.com/v1/api/jobs/us/search/1?${params.toString()}`
  )) as {
    results?: Array<{
      id?: string;
      title?: string;
      company?: { display_name?: string };
      location?: { display_name?: string };
      description?: string;
      redirect_url?: string;
      created?: string;
      salary_min?: number;
      salary_max?: number;
      contract_time?: string;
    }>;
  };

  return (data.results ?? []).map((job) => {
    const location = job.location?.display_name || "United States";
    const salary =
      job.salary_min || job.salary_max
        ? `$${Math.round(job.salary_min ?? job.salary_max ?? 0).toLocaleString()}+`
        : undefined;
    return toListing({
      title: job.title || "Software Engineer",
      company: job.company?.display_name || "Unknown",
      location,
      remote: looksRemote(`${location} ${job.description || ""}`),
      url: job.redirect_url || `https://www.adzuna.com/details/${job.id ?? ""}`,
      description: stripHtml(job.description || ""),
      tags: job.contract_time ? [job.contract_time] : ["adzuna"],
      salary,
      source: "adzuna",
      postedAt: job.created,
    });
  });
}

async function fromFindwork(query: string): Promise<JobListing[]> {
  const key = process.env.FINDWORK_API_KEY?.trim();
  if (!key) return [];

  const params = new URLSearchParams({
    search: query || "software engineer",
    location: "United States",
  });

  const data = (await fetchJson(
    `https://findwork.dev/api/jobs/?${params.toString()}`,
    { headers: { Authorization: `Token ${key}` } }
  )) as {
    results?: Array<{
      id?: string | number;
      role?: string;
      company_name?: string;
      location?: string;
      remote?: boolean;
      text?: string;
      url?: string;
      date_posted?: string;
      employment_type?: string | null;
    }>;
  };

  return (data.results ?? []).map((job) => {
    const location = job.location || (job.remote ? "Remote" : "United States");
    return toListing({
      title: job.role || "Software Engineer",
      company: job.company_name || "Unknown",
      location,
      remote: Boolean(job.remote) || looksRemote(location),
      url: job.url || `https://findwork.dev/jobs/${job.id ?? ""}`,
      description: stripHtml(job.text || ""),
      tags: job.employment_type ? [job.employment_type] : ["findwork"],
      source: "findwork",
      postedAt: job.date_posted,
    });
  });
}

function buildSearchQueries(
  preferredTitles: string[],
  preferNewGrad: boolean,
  query?: string
): string[] {
  if (query?.trim()) return [query.trim()];

  const defaults = [
    "Software Engineer",
    "Backend Engineer",
    "Full Stack Engineer",
    "Frontend Engineer",
  ];
  const titles = (preferredTitles.length ? preferredTitles : defaults)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 5);

  const base = Array.from(
    new Set([
      titles[0] || "Software Engineer",
      "Backend",
      "Full Stack",
      ...titles.slice(1, 3),
    ])
  );

  if (!preferNewGrad) return base.slice(0, 4);

  return Array.from(
    new Set([
      "Software Engineer new grad",
      "new grad software engineer",
      "entry level software engineer",
      "Backend Engineer",
      "Full Stack Engineer",
      ...base.slice(0, 2),
    ])
  ).slice(0, 5);
}

function dedupeJobs(jobs: JobListing[]): JobListing[] {
  const seen = new Set<string>();
  const unique: JobListing[] = [];
  for (const job of jobs) {
    const urlKey = job.url
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/$/, "")
      .split("?")[0];
    const companyTitle = `${job.company.toLowerCase().trim()}|${job.title
      .toLowerCase()
      .trim()}`;
    if (seen.has(urlKey) || seen.has(companyTitle)) continue;
    seen.add(urlKey);
    seen.add(companyTitle);
    unique.push(job);
  }
  return unique;
}

type NamedTask = {
  name: string;
  run: () => Promise<JobListing[]>;
};

export async function fetchLiveJobs(options: {
  preferredTitles: string[];
  preferNewGrad: boolean;
  query?: string;
}): Promise<LiveJobsResult> {
  const queries = buildSearchQueries(
    options.preferredTitles,
    options.preferNewGrad,
    options.query
  );
  const primary = queries[0] || "Software Engineer";
  const secondary = queries[1];

  const tasks: NamedTask[] = [
    { name: "remotive", run: () => fromRemotive(primary) },
    { name: "remoteok", run: () => fromRemoteOk(primary) },
    { name: "arbeitnow", run: () => fromArbeitnow(primary) },
    { name: "jobicy", run: () => fromJobicy(primary) },
    { name: "himalayas", run: () => fromHimalayas(primary) },
  ];

  // Second SE-biased pass when new-grad / alternate titles are in play
  if (secondary && secondary.toLowerCase() !== primary.toLowerCase()) {
    tasks.push(
      { name: "remotive", run: () => fromRemotive(secondary) },
      { name: "jobicy", run: () => fromJobicy(secondary) },
      { name: "himalayas", run: () => fromHimalayas(secondary) }
    );
  }

  // Single-pass sources (RSS / optional APIs / ATS boards)
  tasks.push({
    name: "weworkremotely",
    run: () => fromWeWorkRemotely(primary),
  });
  if (process.env.USAJOBS_API_KEY?.trim()) {
    tasks.push({ name: "usajobs", run: () => fromUsaJobs(primary) });
  }
  if (process.env.ADZUNA_APP_ID?.trim() && process.env.ADZUNA_APP_KEY?.trim()) {
    tasks.push({ name: "adzuna", run: () => fromAdzuna(primary) });
  }
  if (process.env.FINDWORK_API_KEY?.trim()) {
    tasks.push({ name: "findwork", run: () => fromFindwork(primary) });
  }

  for (const board of GREENHOUSE_BOARDS) {
    tasks.push({
      name: `greenhouse:${board}`,
      run: () => fromGreenhouseBoard(board, primary),
    });
  }
  for (const company of LEVER_COMPANIES) {
    tasks.push({
      name: `lever:${company}`,
      run: () => fromLeverCompany(company, primary),
    });
  }

  const settled = await Promise.allSettled(
    tasks.map((task) => withTimeout(task.run()))
  );

  const jobs: JobListing[] = [];
  const succeeded = new Set<string>();
  const attempted = new Set<string>();

  settled.forEach((result, index) => {
    const baseName = tasks[index]?.name.split(":")[0] || "unknown";
    attempted.add(baseName);
    if (result.status === "fulfilled") {
      succeeded.add(baseName);
      jobs.push(...result.value);
    } else {
      console.warn(
        `Job provider ${tasks[index]?.name} failed:`,
        result.reason instanceof Error ? result.reason.message : result.reason
      );
    }
  });

  const unique = dedupeJobs(jobs);
  const sourceNames = Array.from(attempted).sort();

  return {
    jobs: unique,
    stats: {
      sourcesAttempted: sourceNames.length,
      sourcesSucceeded: succeeded.size,
      sourceNames,
      rawCount: unique.length,
    },
  };
}

/** Human-readable source list for README / UI copy. */
export const PUBLIC_JOB_SOURCES = [
  "Remotive",
  "RemoteOK",
  "Arbeitnow",
  "Jobicy",
  "Himalayas",
  "We Work Remotely (RSS)",
  "Greenhouse (public boards)",
  "Lever (public postings)",
  "USAJobs (optional API key)",
  "Adzuna (optional API keys)",
  "Findwork (optional API key)",
] as const;
