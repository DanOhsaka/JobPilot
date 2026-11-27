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
          Matched openings
        </h2>
        <p className="text-sm text-slate-600">
          Ranked against your profile skills, titles, and location preferences. Demo board
          data runs locally so you can try the full pipeline without credentials.
        </p>
      </div>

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
                  {applied ? "Applied" : `${job.matchScore}%`}
                </Badge>
              </div>
              <p className="mt-3 line-clamp-3 text-sm text-slate-600">{job.description}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {job.requirements.map((req) => (
                  <Badge key={req} variant="outline">
                    {req}
                  </Badge>
                ))}
              </div>
              {job.salary ? (
                <p className="mt-3 text-xs font-medium text-teal-800">{job.salary}</p>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
