"use client";

import { formatDistanceToNow } from "date-fns";
import {
  Bell,
  BriefcaseBusiness,
  LoaderCircle,
  Mail,
  Play,
  RotateCcw,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import { useCallback, useMemo, useState } from "react";
import { ApplicationsPanel } from "@/components/applications-panel";
import { ContinuousRunner } from "@/components/continuous-runner";
import { EmailsPanel } from "@/components/emails-panel";
import { JobsPanel } from "@/components/jobs-panel";
import { NotificationsDrawer } from "@/components/notifications-drawer";
import { OverviewStats } from "@/components/overview-stats";
import { SettingsPanel } from "@/components/settings-panel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppData } from "@/hooks/use-app-data";

export function AppShell() {
  const {
    data,
    loading,
    error,
    running,
    localSaveAt,
    persistedLocally,
    refresh,
    runAutomation,
    saveSettings,
    markNotificationsRead,
    respondToEmail,
    updateApplication,
    resetDemo,
  } = useAppData();
  const [tab, setTab] = useState("applications");
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const stableRun = useCallback(() => runAutomation(), [runAutomation]);

  const unread = useMemo(
    () => data?.notifications.filter((n) => !n.read).length ?? 0,
    [data?.notifications]
  );

  async function handleRun() {
    try {
      const result = await runAutomation();
      const notifications = result.notifications ?? [];
      const applied = result.applied ?? [];
      const resumeBlocked = notifications.some((n) =>
        n.title.toLowerCase().includes("resume required")
      );
      const stats = result.searchStats as
        | {
            sourcesAttempted?: number;
            rawCount?: number;
            afterFilters?: number;
          }
        | undefined;
      const statsLine =
        stats && typeof stats.sourcesAttempted === "number"
          ? `Searched ${stats.sourcesAttempted} sources / ${stats.rawCount ?? 0} raw / ${stats.afterFilters ?? 0} after filters`
          : null;

      if (resumeBlocked) {
        toast.error("Add your resume in Settings first", {
          description: "Automation won’t apply until a resume is saved.",
        });
      } else if ((result.searched ?? 0) === 0 || applied.length === 0) {
        toast.message("Automation finished — 0 new roles to apply", {
          description:
            statsLine ??
            "No new matches after Settings filters. Check the Search tab.",
        });
      } else {
        toast.success("Automation finished", {
          description: `Applied to ${applied.length} role(s). Replied to ${result.emailsReplied ?? 0} email(s).`,
        });
      }
      for (const n of notifications.slice(0, 6)) {
        if (n.type === "application_submitted") {
          toast.message(n.title, { description: n.body });
        }
        if (n.type === "email_needs_response" || n.type === "email_replied") {
          toast.message(n.title, { description: n.body });
        }
        if (
          n.type === "automation" &&
          (n.title.toLowerCase().includes("gmail") ||
            n.title.toLowerCase().includes("cover letter") ||
            n.title.toLowerCase().includes("connect gmail"))
        ) {
          toast.message(n.title, { description: n.body });
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Automation failed");
    }
  }

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_top,_#dceee6,_#f4f7f5_45%,_#eef1ef)]">
        <div className="flex items-center gap-3 text-slate-600">
          <LoaderCircle className="size-5 animate-spin" />
          Loading ApplyPilot…
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-lg font-semibold text-slate-900">Couldn’t load data</h1>
          <p className="mt-2 text-sm text-slate-600">{error ?? "Unknown error"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_#d7ebe2,_#f3f6f4_40%,_#ecefeb)] text-slate-900">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-24 right-0 h-72 w-72 rounded-full bg-teal-300/20 blur-3xl" />
        <div className="absolute bottom-0 left-10 h-64 w-64 rounded-full bg-emerald-200/30 blur-3xl" />
      </div>

      <header className="relative border-b border-slate-900/5 bg-white/70 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <p className="text-xs font-semibold tracking-[0.18em] text-teal-800 uppercase">
              ApplyPilot · personal tracker
            </p>
            <h1 className="mt-1 font-[family-name:var(--font-display)] text-2xl tracking-tight text-slate-950 sm:text-3xl">
              Your job search, applied and tracked
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Searches Software Engineer–related roles across many public boards that match
              your Settings filters (titles, Remote / Onsite / Full-time, min resume match %),
              applies with your resume, and tracks each application’s timeline.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setNotificationsOpen(true)}
              className="relative"
            >
              <Bell data-icon="inline-start" />
              Alerts
              {unread > 0 ? (
                <span className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-teal-700 px-1.5 text-[11px] font-semibold text-white">
                  {unread}
                </span>
              ) : null}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const ok = window.confirm(
                  "Reset demo clears your saved profile, Gmail credentials, resume, and applications from this browser and the server. Continue?"
                );
                if (!ok) return;
                void resetDemo().then(() =>
                  toast.message("Demo reset", {
                    description: "Local cache cleared — Save again to keep new edits.",
                  })
                );
              }}
            >
              <RotateCcw data-icon="inline-start" />
              Reset demo
            </Button>
            <Button onClick={() => void handleRun()} disabled={running}>
              {running ? (
                <LoaderCircle data-icon="inline-start" className="animate-spin" />
              ) : (
                <Play data-icon="inline-start" />
              )}
              {running ? "Running…" : "Run automation"}
            </Button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <ContinuousRunner
          settings={data.settings}
          enabled={!running}
          onRan={stableRun}
        />

        {data.settings.continuousEnabled ? (
          <div className="flex flex-col gap-1 rounded-2xl border border-teal-800/15 bg-teal-50/80 px-4 py-3 text-sm text-teal-950 sm:flex-row sm:items-center sm:justify-between">
            <p>
              Continuous mode on — re-runs every{" "}
              <span className="font-semibold">
                {data.settings.continuousIntervalMinutes} min
              </span>{" "}
              while this tab is open
              {data.nextScheduledRun
                ? ` · next around ${formatDistanceToNow(new Date(data.nextScheduledRun), { addSuffix: true })}`
                : ""}
              . Today: {data.applicationsToday ?? 0}/
              {data.settings.maxApplicationsPerDay} applies.
            </p>
            <p className="text-xs text-teal-800/80">
              Keep this tab open for the timer. On Vercel, hourly cron also ticks
              `/api/cron/tick`.
            </p>
          </div>
        ) : null}

        <OverviewStats data={data} />

        <div className="rounded-2xl bg-white/80 p-2 shadow-sm ring-1 ring-slate-900/5 backdrop-blur">
          <Tabs value={tab} onValueChange={setTab}>
            <div className="flex flex-col gap-3 border-b border-slate-100 px-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
              <TabsList className="h-auto w-full flex-wrap justify-start bg-transparent p-0 sm:w-auto">
                <TabsTrigger value="applications" className="gap-1.5">
                  <BriefcaseBusiness className="size-3.5" />
                  Applications
                </TabsTrigger>
                <TabsTrigger value="jobs" className="gap-1.5">
                  Search
                </TabsTrigger>
                <TabsTrigger value="emails" className="gap-1.5">
                  <Mail className="size-3.5" />
                  Gmail
                  {data.emails.filter((e) => e.needsResponse && !e.responded).length >
                  0 ? (
                    <span className="ml-1 inline-flex min-w-4 items-center justify-center rounded-full bg-teal-700 px-1 text-[10px] font-semibold text-white">
                      {
                        data.emails.filter((e) => e.needsResponse && !e.responded)
                          .length
                      }
                    </span>
                  ) : null}
                </TabsTrigger>
                <TabsTrigger value="settings" className="gap-1.5">
                  <Settings2 className="size-3.5" />
                  Settings
                </TabsTrigger>
              </TabsList>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-xs text-slate-500">
                <p>
                  {data.lastAutomationRun
                    ? `Last run ${formatDistanceToNow(new Date(data.lastAutomationRun), { addSuffix: true })}`
                    : "No automation runs yet"}
                </p>
                {persistedLocally ? (
                  <p className="rounded-md bg-teal-50 px-2 py-0.5 font-medium text-teal-900 ring-1 ring-teal-700/15">
                    Saved locally — survives refresh
                    {localSaveAt
                      ? ` · ${formatDistanceToNow(new Date(localSaveAt), { addSuffix: true })}`
                      : ""}
                  </p>
                ) : (
                  <p className="text-amber-800/90">
                    Not cached yet — Save profile & settings once
                  </p>
                )}
              </div>
            </div>

            <TabsContent value="applications" className="mt-0 p-3 sm:p-4">
              <ApplicationsPanel
                applications={data.applications}
                emails={data.emails}
                onUpdate={updateApplication}
              />
            </TabsContent>
            <TabsContent value="jobs" className="mt-0 p-3 sm:p-4">
              <JobsPanel jobs={data.jobs} applications={data.applications} />
            </TabsContent>
            <TabsContent value="emails" className="mt-0 p-3 sm:p-4">
              <EmailsPanel emails={data.emails} onRespond={respondToEmail} />
            </TabsContent>
            <TabsContent value="settings" className="mt-0 p-3 sm:p-4">
              <SettingsPanel
                settings={data.settings}
                profile={data.profile}
                onSave={saveSettings}
                onRefresh={refresh}
              />
            </TabsContent>
          </Tabs>
        </div>
      </main>

      <NotificationsDrawer
        open={notificationsOpen}
        onOpenChange={setNotificationsOpen}
        notifications={data.notifications}
        onMarkAllRead={() => void markNotificationsRead()}
      />
    </div>
  );
}
