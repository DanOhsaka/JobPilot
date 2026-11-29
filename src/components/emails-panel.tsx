"use client";

import { formatDistanceToNow } from "date-fns";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { EmailMessage } from "@/lib/types";

export function EmailsPanel({
  emails,
  onRespond,
}: {
  emails: EmailMessage[];
  onRespond: (
    id: string,
    opts?: { send?: boolean; customBody?: string }
  ) => Promise<unknown>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(emails[0]?.id ?? null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const selected = emails.find((e) => e.id === selectedId) ?? emails[0] ?? null;

  async function handleSend(send: boolean) {
    if (!selected) return;
    setBusy(true);
    try {
      await onRespond(selected.id, {
        send,
        customBody: draft || selected.responseDraft || selected.responseBody,
      });
      toast.success(send ? "Reply sent via Gmail" : "Draft saved", {
        description: send
          ? "Check Gmail Sent on your phone or laptop"
          : selected.subject,
      });
      setDraft("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to respond");
    } finally {
      setBusy(false);
    }
  }

  if (emails.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
        <p className="font-medium text-slate-800">Gmail inbox is quiet</p>
        <p className="mt-1 text-sm text-slate-500">
          Connect Gmail in Settings (address + app password), enable Watch Gmail, then
          run automation. Only mail matched to your applications—or clear recruiter
          asks that need a reply—shows here. No-reply / ATS auto-acks stay FYI.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[0.95fr_1.05fr]">
      <div className="space-y-2">
        {emails.map((email) => (
          <button
            key={email.id}
            type="button"
            onClick={() => {
              setSelectedId(email.id);
              setDraft(email.responseDraft || email.responseBody || "");
            }}
            className={`w-full rounded-xl border p-4 text-left transition ${
              selected?.id === email.id
                ? "border-teal-700/30 bg-teal-50/70"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900">{email.subject}</p>
                <p className="text-sm text-slate-600">{email.from}</p>
              </div>
              {email.responded ? (
                <Badge variant="secondary">Replied</Badge>
              ) : email.needsResponse ? (
                <Badge>Needs reply</Badge>
              ) : (
                <Badge variant="outline">FYI</Badge>
              )}
            </div>
            <p className="mt-2 line-clamp-2 text-xs text-slate-500">{email.snippet}</p>
            <p className="mt-2 text-[11px] text-slate-400">
              {formatDistanceToNow(new Date(email.receivedAt), { addSuffix: true })}
            </p>
          </button>
        ))}
      </div>

      {selected ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl text-slate-950">
              {selected.subject}
            </h2>
            <p className="text-sm text-slate-600">
              From {selected.from} · to {selected.to}
            </p>
          </div>

          <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200">
            {selected.body}
          </pre>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              {selected.responded ? "Sent reply" : "Reply"}
            </h3>
            <Textarea
              className="min-h-40"
              value={
                draft ||
                selected.responseBody ||
                selected.responseDraft ||
                ""
              }
              onChange={(e) => setDraft(e.target.value)}
              disabled={selected.responded}
              placeholder="Automation will draft a reply based on the recruiter ask…"
            />
            {!selected.responded ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy} onClick={() => void handleSend(true)}>
                    Send reply now
                  </Button>
                  <Button
                    disabled={busy}
                    variant="outline"
                    onClick={() => void handleSend(false)}
                  >
                    Save draft
                  </Button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Send uses real Gmail SMTP (requires Gmail connected in Settings) so
                  the message appears in your Sent folder.
                </p>
              </div>
            ) : (
              <p className="text-xs text-teal-800">
                Sent via Gmail SMTP{" "}
                {selected.responseSentAt
                  ? formatDistanceToNow(new Date(selected.responseSentAt), {
                      addSuffix: true,
                    })
                  : "recently"}
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
