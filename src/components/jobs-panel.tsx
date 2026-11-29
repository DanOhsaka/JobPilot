"use client";

import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Application, JobListing } from "@/lib/types";

export function JobsPanel({
  jobs,
  applications,
}: {
  jobs: JobListing[];
  applications: Application[];
}) {
  const appliedIds = new Set(applications.map((a) => a.jobId));

  return (
    <div className="space-y-3">
      <div>
        <h2 className="font-[family-name:var(--font-display)] text-xl text-slate-950">
          Live job matches
        </h2>
        <p className="text-sm text-slate-600">
          Software Engineer–family roles from public boards (Remotive, RemoteOK, Jobicy,
          Himalayas, We Work Remotely, Greenhouse, Lever, Arbeitnow, plus optional USAJobs /
          Adzuna / Findwork keys), filtered by your Settings (preferred titles, Remote /
          Hybrid / Onsite / Full-time, United States only) and ranked as a resume match %.
          LinkedIn / Indeed full scrape is not available from this deploy. Run automation
          only applies when those filters and your minimum match % all pass.
        </p>
      </div>

      {jobs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
          <p className="font-medium text-slate-800">No matching roles yet</p>
          <p className="mt-1 text-sm text-slate-500">
            Set preferred roles, work mode, and US-only in{" "}
            <span className="font-medium">Settings</span>, then hit{" "}
            <span className="font-medium">Run automation</span>.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {jobs.map((job) => {
            const applied = appliedIds.has(job.id);
            return (
              <article
                key={job.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-medium text-slate-900">{job.title}</h3>
                    <p className="text-sm text-slate-600">
                      {job.company} · {job.remote ? "Remote" : job.location}
                    </p>
                  </div>
                  <Badge variant={applied ? "secondary" : "default"}>
                    {applied ? "Applied" : `${job.matchScore}% match`}
                  </Badge>
                </div>
                <p className="mt-3 line-clamp-3 text-sm text-slate-600">{job.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge variant="outline">{job.source}</Badge>
                  {job.requirements.slice(0, 6).map((req) => (
                    <Badge key={req} variant="outline">
                      {req}
                    </Badge>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {job.salary ? (
                    <p className="text-xs font-medium text-teal-800">{job.salary}</p>
                  ) : null}
                  <a
                    href={job.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[0.8rem] font-medium hover:bg-muted"
                  >
                    <ExternalLink className="size-3.5" />
                    Open listing
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
