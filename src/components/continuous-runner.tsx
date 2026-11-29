"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { AutomationSettings } from "@/lib/types";

/**
 * Keeps automation alive while this tab is open when continuous mode is enabled.
 * Complements Vercel Cron (hourly) for longer-running personal use.
 */
export function ContinuousRunner({
  settings,
  enabled,
  onRan,
}: {
  settings: AutomationSettings;
  enabled: boolean;
  onRan: () => Promise<unknown>;
}) {
  const runningRef = useRef(false);
  const intervalMs = Math.max(5, settings.continuousIntervalMinutes || 30) * 60_000;

  useEffect(() => {
    if (!enabled || !settings.continuousEnabled) return;

    const tick = async () => {
      if (document.visibilityState === "hidden") return;
      if (runningRef.current) return;
      runningRef.current = true;
      try {
        const result = (await onRan()) as {
          applied?: unknown[];
          emailsDrafted?: number;
          emailsReplied?: number;
        };
        toast.message("Continuous run finished", {
          description: `Applied ${result.applied?.length ?? 0} · drafts ${result.emailsDrafted ?? 0} · sent ${result.emailsReplied ?? 0}`,
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Continuous run failed");
      } finally {
        runningRef.current = false;
      }
    };

    // First follow-up after one interval (manual Run still available immediately).
    const id = window.setInterval(() => void tick(), intervalMs);
    return () => window.clearInterval(id);
  }, [enabled, settings.continuousEnabled, settings.continuousIntervalMinutes, intervalMs, onRan]);

  return null;
}
