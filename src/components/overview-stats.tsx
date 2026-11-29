import { formatDistanceToNow } from "date-fns";
import type { AppData } from "@/lib/types";

export function OverviewStats({ data }: { data: AppData }) {
  const submitted = data.applications.filter((a) =>
    ["submitted", "awaiting_response", "interview", "offer"].includes(a.status)
  ).length;
  const awaiting = data.applications.filter((a) => a.status === "awaiting_response").length;
  const interviews = data.applications.filter((a) => a.status === "interview").length;
  const needsReply = data.emails.filter((e) => e.needsResponse && !e.responded).length;

  const items = [
    { label: "Active applications", value: data.applications.length, hint: "Tracked in store" },
    { label: "Submitted+", value: submitted, hint: "Past the apply step" },
    { label: "Awaiting reply", value: awaiting, hint: "Waiting on employers" },
    { label: "Interviews", value: interviews, hint: "Moved forward" },
    { label: "Emails needing reply", value: needsReply, hint: "Gmail watch" },
  ];

  return (
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-2xl bg-white/75 p-4 shadow-sm ring-1 ring-slate-900/5 backdrop-blur transition hover:-translate-y-0.5 hover:bg-white"
        >
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            {item.label}
          </p>
          <p className="mt-2 font-[family-name:var(--font-display)] text-3xl text-slate-950">
            {item.value}
          </p>
          <p className="mt-1 text-xs text-slate-500">{item.hint}</p>
        </div>
      ))}
      {data.lastAutomationRun ? (
        <p className="sr-only">
          Last automation{" "}
          {formatDistanceToNow(new Date(data.lastAutomationRun), { addSuffix: true })}
        </p>
      ) : null}
    </section>
  );
}
