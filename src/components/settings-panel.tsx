"use client";

import { useEffect, useRef, useState } from "react";
import { FileUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { AutomationSettings, UserProfile, WorkMode } from "@/lib/types";
import { DEFAULT_SE_TITLES } from "@/lib/jobs/match";

export function SettingsPanel({
  settings,
  profile,
  onSave,
  onRefresh,
}: {
  settings: AutomationSettings;
  profile: UserProfile;
  onSave: (payload: {
    settings?: Partial<AutomationSettings>;
    profile?: Partial<UserProfile>;
  }) => Promise<void>;
  /** Called after resume upload so the parent can refresh + cache localStorage. */
  onRefresh?: () => Promise<void>;
}) {
  const [localSettings, setLocalSettings] = useState(settings);
  const [localProfile, setLocalProfile] = useState(profile);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastSyncedResumeAt = useRef(profile.resumeUploadedAt);

  // Only sync from server when we're not mid-edit, or when a resume upload landed.
  useEffect(() => {
    const resumeChanged = profile.resumeUploadedAt !== lastSyncedResumeAt.current;
    if (dirty && !resumeChanged) return;
    setLocalSettings(settings);
    setLocalProfile(profile);
    lastSyncedResumeAt.current = profile.resumeUploadedAt;
    if (resumeChanged) setDirty(false);
  }, [settings, profile, dirty]);

  function updateProfile(patch: Partial<UserProfile>) {
    setDirty(true);
    setLocalProfile((p) => ({ ...p, ...patch }));
  }

  function updateSettings(patch: Partial<AutomationSettings>) {
    setDirty(true);
    setLocalSettings((s) => ({ ...s, ...patch }));
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({ settings: localSettings, profile: localProfile });
      setDirty(false);
      toast.success("Settings saved", {
        description: "Saved locally — survives refresh on this browser",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleResumeFile(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/resume", { method: "POST", body: form });
      const json = (await res.json()) as {
        error?: string;
        profile?: UserProfile;
        chars?: number;
        filledFromResume?: Partial<UserProfile>;
      };
      if (!res.ok) throw new Error(json.error || "Upload failed");
      if (json.profile) {
        setLocalProfile(json.profile);
        lastSyncedResumeAt.current = json.profile.resumeUploadedAt;
        setDirty(false);
      }
      await onRefresh?.();
      toast.success(`Resume uploaded: ${file.name}`, {
        description: json.filledFromResume?.fullName
          ? `Profile updated for ${json.filledFromResume.fullName} · ${json.chars?.toLocaleString() ?? 0} characters`
          : `${json.chars?.toLocaleString() ?? 0} characters extracted — review Candidate profile below`,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function clearResume() {
    const next = {
      ...localProfile,
      resumeText: "",
      resumeFileName: undefined,
      resumeUploadedAt: undefined,
    };
    setLocalProfile(next);
    setDirty(true);
    await onSave({ profile: next });
    setDirty(false);
    toast.message("Resume cleared");
  }

  const resumeReady = Boolean(localProfile.resumeText.trim());

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-xl text-slate-950">
            Automation
          </h2>
          <p className="text-sm text-slate-600">
            Control search, apply volume, Gmail watching, and whether replies send
            automatically.
          </p>
        </div>

        <ToggleRow
          label="Auto-search jobs"
          description="Refresh matched openings each run"
          checked={localSettings.autoSearch}
          onCheckedChange={(checked) => updateSettings({ autoSearch: checked })}
        />
        <ToggleRow
          label="Auto-apply"
          description="Only apply when title, work mode, and resume match % all pass your filters below"
          checked={localSettings.autoApply}
          onCheckedChange={(checked) => updateSettings({ autoApply: checked })}
        />
        <ToggleRow
          label="New grad / entry-level focus"
          description="Prefer junior, new grad, and early-career roles when searching"
          checked={localProfile.preferNewGrad !== false}
          onCheckedChange={(checked) => updateProfile({ preferNewGrad: checked })}
        />

        <div className="space-y-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-3">
          <div>
            <p className="text-sm font-medium text-slate-900">Work mode filters</p>
            <p className="text-xs text-slate-500">
              Run automation only applies to listings that match at least one selected mode
              (and Full-time when checked). Pair with United States only below. Set these
              before running.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {(
              [
                { id: "remote", label: "Remote" },
                { id: "hybrid", label: "Hybrid" },
                { id: "onsite", label: "Onsite" },
              ] as const
            ).map((mode) => {
              const selected = (localProfile.workModes ?? ["remote", "hybrid", "onsite"]).includes(
                mode.id
              );
              return (
                <label
                  key={mode.id}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-teal-700"
                    checked={selected}
                    onChange={(e) => {
                      const current = new Set<WorkMode>(
                        localProfile.workModes ?? ["remote", "hybrid", "onsite"]
                      );
                      if (e.target.checked) current.add(mode.id);
                      else current.delete(mode.id);
                      const next = Array.from(current);
                      updateProfile({
                        workModes: next.length ? next : [mode.id],
                        remoteOnly: next.length === 1 && next[0] === "remote",
                      });
                    }}
                  />
                  {mode.label}
                </label>
              );
            })}
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
              <input
                type="checkbox"
                className="size-4 accent-teal-700"
                checked={localProfile.requireFullTime !== false}
                onChange={(e) => updateProfile({ requireFullTime: e.target.checked })}
              />
              Full-time
            </label>
          </div>
        </div>
        <ToggleRow
          label="United States only"
          description="Search and Run automation keep US / Remote US roles (state names, Remote (US)); drop Worldwide-only, EU, India, and other clear non-US locations"
          checked={localProfile.usOnly !== false}
          onCheckedChange={(checked) => updateProfile({ usOnly: checked })}
        />
        <ToggleRow
          label="Keep automation running"
          description="Re-run search/apply/Gmail watch on a timer while this tab stays open (plus hourly cron on Vercel)"
          checked={localSettings.continuousEnabled}
          onCheckedChange={(checked) => updateSettings({ continuousEnabled: checked })}
        />
        <ToggleRow
          label="Demo recruiter inbox"
          description="Simulate Gmail threads if no Gmail app password is configured"
          checked={localSettings.demoMode}
          onCheckedChange={(checked) => updateSettings({ demoMode: checked })}
        />
        <ToggleRow
          label="Watch Gmail"
          description="Scan your inbox for job-application emails and draft context-aware replies"
          checked={localSettings.gmailWatchEnabled}
          onCheckedChange={(checked) => updateSettings({ gmailWatchEnabled: checked })}
        />
        <ToggleRow
          label="Auto-reply emails"
          description="Draft replies from email context; send only if approval is off and Gmail is connected"
          checked={localSettings.autoReplyEmails}
          onCheckedChange={(checked) => updateSettings({ autoReplyEmails: checked })}
        />
        <ToggleRow
          label="Require reply approval"
          description="Recommended — keep drafts for you to review in Gmail tab before sending"
          checked={localSettings.requireReplyApproval}
          onCheckedChange={(checked) => updateSettings({ requireReplyApproval: checked })}
        />

        <div className="space-y-3 rounded-lg border border-teal-700/25 bg-teal-50/50 p-3 ring-1 ring-teal-700/10">
          <div>
            <p className="text-sm font-medium text-slate-900">Gmail connection</p>
            <p className="text-xs text-slate-600">
              Paste your Gmail address and a Google{" "}
              <a
                className="underline"
                href="https://myaccount.google.com/apppasswords"
                target="_blank"
                rel="noreferrer"
              >
                App Password
              </a>{" "}
              here, then Save. (2FA required.) On Vercel, also set env vars{" "}
              <code className="text-[11px]">GMAIL_USER</code> and{" "}
              <code className="text-[11px]">GMAIL_APP_PASSWORD</code> so credentials
              survive restarts. With Gmail connected, each successful apply emails the
              cover letter + tailored resume to this inbox (subject{" "}
              <code className="text-[11px]">Cover letter: …</code>), and approved
              replies land in Sent.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="gmailUser">Gmail address</Label>
              <Input
                id="gmailUser"
                type="email"
                placeholder="you@gmail.com"
                autoComplete="username"
                value={localSettings.gmailUser ?? ""}
                onChange={(e) => updateSettings({ gmailUser: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gmailPass">Gmail app password</Label>
              <Input
                id="gmailPass"
                type="password"
                placeholder="16-character app password"
                autoComplete="current-password"
                value={localSettings.gmailAppPassword ?? ""}
                onChange={(e) => updateSettings({ gmailAppPassword: e.target.value })}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !dirty}
            >
              {saving ? "Saving…" : dirty ? "Save profile & settings" : "Saved"}
            </Button>
            {dirty ? (
              <span className="text-xs font-medium text-amber-800">
                Saves Gmail, toggles, and candidate profile
              </span>
            ) : null}
          </div>
        </div>

        <ToggleRow
          label="Notify on submit"
          description="Alert when an application is submitted"
          checked={localSettings.notifyOnSubmit}
          onCheckedChange={(checked) => updateSettings({ notifyOnSubmit: checked })}
        />
        <ToggleRow
          label="Notify on email"
          description="Alert when Gmail needs a response"
          checked={localSettings.notifyOnEmail}
          onCheckedChange={(checked) => updateSettings({ notifyOnEmail: checked })}
        />

        <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
          <p className="text-sm font-medium text-slate-900">Application CSV export</p>
          <p className="mt-1 text-xs text-slate-600">
            Local runs append rows to{" "}
            <code className="text-[11px]">data/applications-artifacts.csv</code>. On
            Vercel that folder is ephemeral — download the same CSV anytime:
          </p>
          <a
            className="mt-2 inline-flex text-sm font-medium text-teal-800 underline"
            href="/api/exports/cover-letters"
          >
            Download cover letters CSV
          </a>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="maxApps">Max applications / run</Label>
            <Input
              id="maxApps"
              type="number"
              min={1}
              max={10}
              value={localSettings.maxApplicationsPerRun}
              onChange={(e) =>
                updateSettings({ maxApplicationsPerRun: Number(e.target.value) || 1 })
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="maxDay">Max applications / day</Label>
            <Input
              id="maxDay"
              type="number"
              min={1}
              max={100}
              value={localSettings.maxApplicationsPerDay ?? 20}
              onChange={(e) =>
                updateSettings({ maxApplicationsPerDay: Number(e.target.value) || 1 })
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="minScore">Minimum resume match %</Label>
            <Input
              id="minScore"
              type="number"
              min={0}
              max={100}
              value={localSettings.minMatchScore}
              onChange={(e) =>
                updateSettings({ minMatchScore: Number(e.target.value) || 0 })
              }
            />
            <p className="text-xs text-slate-500">
              Automation skips any role below this resume match percentage (e.g. 60).
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="interval">Continuous interval (minutes)</Label>
            <Input
              id="interval"
              type="number"
              min={5}
              max={240}
              value={localSettings.continuousIntervalMinutes ?? 30}
              onChange={(e) =>
                updateSettings({
                  continuousIntervalMinutes: Math.max(5, Number(e.target.value) || 30),
                })
              }
            />
          </div>
        </div>
      </section>

      <div className="space-y-6">
        <section className="space-y-4 rounded-xl border border-teal-700/20 bg-teal-50/40 p-4 ring-1 ring-teal-700/10">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-xl text-slate-950">
                Your resume
              </h2>
              <p className="text-sm text-slate-600">
                Upload your resume — we extract the text and fill Candidate profile fields
                (name, email, skills, etc.) for applications.
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                resumeReady
                  ? "bg-teal-700 text-white"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              {resumeReady ? "Ready for apply" : "Required"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.markdown,.pdf,.docx,text/plain"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleResumeFile(file);
              }}
            />
            <Button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <FileUp data-icon="inline-start" />
              {uploading ? "Uploading…" : "Upload resume"}
            </Button>
            {resumeReady ? (
              <Button type="button" variant="outline" onClick={() => void clearResume()}>
                <Trash2 data-icon="inline-start" />
                Clear
              </Button>
            ) : null}
          </div>

          <p className="text-xs text-slate-500">
            Supports <span className="font-medium">.pdf</span>,{" "}
            <span className="font-medium">.docx</span>,{" "}
            <span className="font-medium">.txt</span>, and{" "}
            <span className="font-medium">.md</span>. Scroll down after upload to review the
            auto-filled Candidate profile, then Save.
          </p>

          {localProfile.resumeFileName ? (
            <p className="text-sm text-slate-700">
              Current file:{" "}
              <span className="font-medium">{localProfile.resumeFileName}</span>
              {localProfile.resumeUploadedAt
                ? ` · updated ${new Date(localProfile.resumeUploadedAt).toLocaleString()}`
                : null}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="resumeText">Resume text</Label>
            <Textarea
              id="resumeText"
              className="min-h-48 bg-white font-mono text-xs"
              placeholder="Paste your full resume here…"
              value={localProfile.resumeText}
              onChange={(e) =>
                updateProfile({
                  resumeText: e.target.value,
                  resumeFileName: localProfile.resumeFileName || "pasted-resume.txt",
                  resumeUploadedAt: new Date().toISOString(),
                })
              }
            />
            <p className="text-xs text-slate-500">
              {localProfile.resumeText.trim().length.toLocaleString()} characters
            </p>
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-xl text-slate-950">
                Candidate profile
              </h2>
              <p className="text-sm text-slate-600">
                Auto-filled from your resume when possible. Edit anything, then save — changes
                won’t snap back while you’re typing.
              </p>
            </div>
            {dirty ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">
                Unsaved changes
              </span>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Full name"
              value={localProfile.fullName}
              onChange={(v) => updateProfile({ fullName: v })}
            />
            <Field
              label="Email"
              value={localProfile.email}
              onChange={(v) => updateProfile({ email: v })}
            />
            <Field
              label="Phone"
              value={localProfile.phone}
              onChange={(v) => updateProfile({ phone: v })}
            />
            <Field
              label="Location"
              value={localProfile.location}
              onChange={(v) => updateProfile({ location: v })}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Headline</Label>
            <Input
              value={localProfile.headline}
              onChange={(e) => updateProfile({ headline: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Summary</Label>
            <Textarea
              className="min-h-28"
              value={localProfile.summary}
              onChange={(e) => updateProfile({ summary: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Skills (comma-separated)</Label>
            <Input
              value={localProfile.skills.join(", ")}
              onChange={(e) =>
                updateProfile({
                  skills: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label>Preferred roles (comma-separated)</Label>
            <Input
              value={localProfile.preferredTitles.join(", ")}
              onChange={(e) =>
                updateProfile({
                  preferredTitles: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
            <p className="text-xs text-slate-500">
              Centered on Software Engineer and related roles. Run automation never applies
              to mismatched titles (e.g. Office Assistant). Defaults:{" "}
              {DEFAULT_SE_TITLES.slice(0, 5).join(", ")}…
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                updateProfile({ preferredTitles: [...DEFAULT_SE_TITLES] })
              }
            >
              Reset to Software Engineer defaults
            </Button>
          </div>

          <Button onClick={() => void handleSave()} disabled={saving || !dirty}>
            {saving ? "Saving…" : dirty ? "Save profile & settings" : "Saved"}
          </Button>
        </section>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-3">
      <div>
        <p className="text-sm font-medium text-slate-900">{label}</p>
        <p className="text-xs text-slate-500">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
