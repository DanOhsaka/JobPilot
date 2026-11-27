"use client";

import { format, formatDistanceToNow } from "date-fns";
import { useMemo, useState } from "react";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import type { Application, ApplicationStatus, EmailMessage } from "@/lib/types";

type AppFilter = "in_scope" | "out_of_scope" | "all" | ApplicationStatus;

const FILTERS: AppFilter[] = [
  "in_scope",
  "all",
  "out_of_scope",
  "awaiting_response",
  "interview",
  "applying",
  "submitted",
  "offer",
  "rejected",
];

function filterLabel(f: AppFilter): string {
  if (f === "in_scope") return "In scope (US/SE)";
  if (f === "out_of_scope") return "Out of scope";
  if (f === "all") return "All";
  return f.replaceAll("_", " ");
}

export function ApplicationsPanel({
  applications,
  emails,
  onUpdate,
}: {
  applications: Application[];
  emails: EmailMessage[];
  onUpdate: (payload: { id: string; status?: string; notes?: string }) => Promise<void>;
}) {
  const [filter, setFilter] = useState<AppFilter>("in_scope");
  const inScopeApps = useMemo(
    () => applications.filter((a) => !a.outOfScope),
    [applications]
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    inScopeApps[0]?.id ?? applications[0]?.id ?? null
  );
  const [notes, setNotes] = useState("");

  const filtered = useMemo(() => {
    if (filter === "in_scope") return applications.filter((a) => !a.outOfScope);
    if (filter === "out_of_scope") return applications.filter((a) => a.outOfScope);
    if (filter === "all") return applications;
    return applications.filter((a) => a.status === filter);
  }, [applications, filter]);

  const selected =
    applications.find((a) => a.id === selectedId) ?? filtered[0] ?? null;

  const relatedEmails = emails.filter((e) => e.applicationId === selected?.id);

  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? "default" : "outline"}
              onClick={() => setFilter(f)}
            >
              {filterLabel(f)}
            </Button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
            <p className="font-medium text-slate-800">
              {filter === "in_scope"
                ? "No in-scope applications yet"
                : filter === "out_of_scope"
                  ? "No out-of-scope applications"
                  : "No applications yet"}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {filter === "in_scope"
                ? "Berlin / EU / internship apps are hidden here — open Out of scope to review them. Run automation only applies to US Software Engineer–related roles at or above your min match %."
                : "Configure preferred roles and work mode in Settings, then hit Run automation — it only applies to matching Software Engineer–related roles at or above your min match %."}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => {
                  setSelectedId(app.id);
                  setNotes(app.notes);
                }}
                className={`w-full rounded-xl border p-4 text-left transition ${
                  selected?.id === app.id
                    ? "border-teal-700/30 bg-teal-50/70 shadow-sm"
                    : app.outOfScope
                      ? "border-slate-200 bg-slate-50/80 opacity-80 hover:border-slate-300"
                      : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">{app.title}</p>
                    <p className="text-sm text-slate-600">
                      {app.company} · {app.remote ? "Remote" : app.location}
                    </p>
                  </div>
                  <StatusBadge status={app.status} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <Badge variant="secondary">{app.matchScore}% match</Badge>
                  {app.outOfScope ? (
                    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                      Out of scope
                    </Badge>
                  ) : null}
                  <span>Updated {formatDistanceToNow(new Date(app.updatedAt), { addSuffix: true })}</span>
                </div>
                {app.outOfScope && app.outOfScopeReason ? (
                  <p className="mt-2 text-xs text-amber-800/90">{app.outOfScopeReason}</p>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        {!selected ? (
          <p className="text-sm text-slate-500">Select an application to inspect its timeline.</p>
        ) : (
          <div className="space-y-4">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-xl text-slate-950">
                {selected.title}
              </h2>
              <p className="text-sm text-slate-600">
                {selected.company} · {selected.source}
                {selected.confirmationId ? ` · ${selected.confirmationId}` : ""}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={selected.status} />
                {selected.outOfScope ? (
                  <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                    Out of scope
                    {selected.outOfScopeReason ? ` · ${selected.outOfScopeReason}` : ""}
                  </Badge>
                ) : null}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Timeline
              </h3>
              <ScrollArea className="mt-2 h-56 rounded-lg border border-slate-200 bg-white p-3">
                <ol className="space-y-3">
                  {[...selected.timeline].reverse().map((event) => (
                    <li key={event.id} className="border-l-2 border-teal-600/30 pl-3">
                      <p className="text-sm font-medium text-slate-800">{event.message}</p>
                      <p className="text-xs text-slate-500">
                        {format(new Date(event.at), "MMM d, h:mm a")} · {event.type}
                      </p>
                    </li>
                  ))}
                </ol>
              </ScrollArea>
            </div>

            {relatedEmails.length > 0 ? (
              <div>
                <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  Linked emails
                </h3>
                <ul className="mt-2 space-y-2">
                  {relatedEmails.map((email) => (
                    <li
                      key={email.id}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      <p className="font-medium text-slate-800">{email.subject}</p>
                      <p className="text-xs text-slate-500">
                        {email.responded
                          ? `Replied ${email.responseSentAt ? formatDistanceToNow(new Date(email.responseSentAt), { addSuffix: true }) : ""}`
                          : email.needsResponse
                            ? "Needs response"
                            : "No reply needed"}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="space-y-2">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Notes
              </h3>
              <Textarea
                value={notes || selected.notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add private notes about this process…"
                className="min-h-24 bg-white"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    void onUpdate({ id: selected.id, notes: notes || selected.notes })
                  }
                >
                  Save notes
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void onUpdate({ id: selected.id, status: "interview" })}
                >
                  Mark interview
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void onUpdate({ id: selected.id, status: "rejected" })}
                >
                  Mark rejected
                </Button>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Resume used
              </h3>
              <p className="mt-1 text-sm text-slate-800">
                {selected.resumeFileName || selected.resumeVersion}
              </p>
              {selected.resumeExcerpt ? (
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs text-slate-600">
                  {selected.resumeExcerpt}
                </pre>
              ) : null}
            </div>

            {selected.coverLetter ? (
              <details className="rounded-lg border border-slate-200 bg-white p-3">
                <summary className="cursor-pointer text-sm font-medium text-slate-800">
                  Cover letter used
                </summary>
                <pre className="mt-2 whitespace-pre-wrap text-xs text-slate-600">
                  {selected.coverLetter}
                </pre>
              </details>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
