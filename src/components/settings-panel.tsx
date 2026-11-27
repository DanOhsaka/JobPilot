"use client";

import { useEffect, useRef, useState } from "react";
import { FileUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { AutomationSettings, UserProfile } from "@/lib/types";

export function SettingsPanel({
  settings,
  profile,
  onSave,
}: {
  settings: AutomationSettings;
  profile: UserProfile;
  onSave: (payload: {
    settings?: Partial<AutomationSettings>;
    profile?: Partial<UserProfile>;
  }) => Promise<void>;
}) {
  const [localSettings, setLocalSettings] = useState(settings);
  const [localProfile, setLocalProfile] = useState(profile);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLocalSettings(settings);
    setLocalProfile(profile);
  }, [settings, profile]);

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({ settings: localSettings, profile: localProfile });
      toast.success("Settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleResumeFile(file: File) {
    setUploading(true);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".markdown")) {
        const text = (await file.text()).trim();
        if (!text) throw new Error("That file looks empty");
        const next = {
          ...localProfile,
          resumeText: text,
          resumeFileName: file.name,
          resumeUploadedAt: new Date().toISOString(),
        };
        setLocalProfile(next);
        await onSave({ profile: next });
        toast.success(`Resume loaded from ${file.name}`, {
          description: `${text.length.toLocaleString()} characters — used on the next automation run`,
        });
        return;
      }

      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/resume", { method: "POST", body: form });
      const json = (await res.json()) as {
        error?: string;
        profile?: UserProfile;
        chars?: number;
      };
      if (!res.ok) throw new Error(json.error || "Upload failed");
      if (json.profile) setLocalProfile(json.profile);
      toast.success(`Resume uploaded: ${file.name}`, {
        description:
          lower.endsWith(".pdf") || lower.endsWith(".doc") || lower.endsWith(".docx")
            ? "For best cover letters, also paste plain text below, then Save."
            : `${json.chars?.toLocaleString() ?? 0} characters saved`,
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
    await onSave({ profile: next });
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
          onCheckedChange={(checked) =>
            setLocalSettings((s) => ({ ...s, autoSearch: checked }))
          }
        />
        <ToggleRow
          label="Auto-apply"
          description="Submit applications for high-match roles using your saved resume"
          checked={localSettings.autoApply}
          onCheckedChange={(checked) =>
            setLocalSettings((s) => ({ ...s, autoApply: checked }))
          }
        />
        <ToggleRow
          label="Watch Gmail"
          description="Scan for job-application threads that need a reply"
          checked={localSettings.gmailWatchEnabled}
          onCheckedChange={(checked) =>
            setLocalSettings((s) => ({ ...s, gmailWatchEnabled: checked }))
          }
        />
        <ToggleRow
          label="Auto-reply emails"
          description="Draft and send recruiter responses"
          checked={localSettings.autoReplyEmails}
          onCheckedChange={(checked) =>
            setLocalSettings((s) => ({ ...s, autoReplyEmails: checked }))
          }
        />
        <ToggleRow
          label="Require reply approval"
          description="Recommended for personal use — save drafts so you review before anything leaves your inbox"
          checked={localSettings.requireReplyApproval}
          onCheckedChange={(checked) =>
            setLocalSettings((s) => ({ ...s, requireReplyApproval: checked }))
          }
        />
        <ToggleRow
          label="Notify on submit"
          description="Alert when an application is submitted"
          checked={localSettings.notifyOnSubmit}
          onCheckedChange={(checked) =>
            setLocalSettings((s) => ({ ...s, notifyOnSubmit: checked }))
          }
        />
        <ToggleRow
          label="Notify on email"
          description="Alert when Gmail needs a response"
          checked={localSettings.notifyOnEmail}
          onCheckedChange={(checked) =>
            setLocalSettings((s) => ({ ...s, notifyOnEmail: checked }))
          }
        />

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
                setLocalSettings((s) => ({
                  ...s,
                  maxApplicationsPerRun: Number(e.target.value) || 1,
                }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="minScore">Minimum match score</Label>
            <Input
              id="minScore"
              type="number"
              min={0}
              max={100}
              value={localSettings.minMatchScore}
              onChange={(e) =>
                setLocalSettings((s) => ({
                  ...s,
                  minMatchScore: Number(e.target.value) || 0,
                }))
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
                Automation attaches this resume and uses it for cover letters when you
                hit Run automation.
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
              accept=".txt,.md,.markdown,.pdf,.doc,.docx,text/plain"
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
            Best: upload a <span className="font-medium">.txt</span> or{" "}
            <span className="font-medium">.md</span> export, or paste plain text below.
            PDF/DOCX are accepted and tracked by filename; paste text too for stronger
            cover letters.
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
                setLocalProfile((p) => ({
                  ...p,
                  resumeText: e.target.value,
                  resumeFileName: p.resumeFileName || "pasted-resume.txt",
                  resumeUploadedAt: new Date().toISOString(),
                }))
              }
            />
            <p className="text-xs text-slate-500">
              {localProfile.resumeText.trim().length.toLocaleString()} characters
            </p>
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl text-slate-950">
              Candidate profile
            </h2>
            <p className="text-sm text-slate-600">
              Used to score jobs, fill applications, and write email replies.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Full name"
              value={localProfile.fullName}
              onChange={(v) => setLocalProfile((p) => ({ ...p, fullName: v }))}
            />
            <Field
              label="Email"
              value={localProfile.email}
              onChange={(v) => setLocalProfile((p) => ({ ...p, email: v }))}
            />
            <Field
              label="Phone"
              value={localProfile.phone}
              onChange={(v) => setLocalProfile((p) => ({ ...p, phone: v }))}
            />
            <Field
              label="Location"
              value={localProfile.location}
              onChange={(v) => setLocalProfile((p) => ({ ...p, location: v }))}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Headline</Label>
            <Input
              value={localProfile.headline}
              onChange={(e) =>
                setLocalProfile((p) => ({ ...p, headline: e.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label>Summary</Label>
            <Textarea
              className="min-h-28"
              value={localProfile.summary}
              onChange={(e) =>
                setLocalProfile((p) => ({ ...p, summary: e.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label>Skills (comma-separated)</Label>
            <Input
              value={localProfile.skills.join(", ")}
              onChange={(e) =>
                setLocalProfile((p) => ({
                  ...p,
                  skills: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label>Preferred titles (comma-separated)</Label>
            <Input
              value={localProfile.preferredTitles.join(", ")}
              onChange={(e) =>
                setLocalProfile((p) => ({
                  ...p,
                  preferredTitles: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                }))
              }
            />
          </div>

          <Button onClick={() => void handleSave()} disabled={saving}>
            {saving ? "Saving…" : "Save profile & settings"}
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
