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
          searched?: number;
          emailsDrafted?: number;
          emailsReplied?: number;
          searchStats?: {
            sourcesAttempted?: number;
            rawCount?: number;
            afterFilters?: number;
          };
        };
        const stats = result.searchStats;
        const statsLine =
          stats && typeof stats.sourcesAttempted === "number"
            ? ` · ${stats.sourcesAttempted} sources / ${stats.rawCount ?? 0} raw / ${stats.afterFilters ?? 0} after filters`
            : "";
        toast.message("Continuous run finished", {
          description:
            (result.searched ?? 0) === 0
              ? `0 new roles${statsLine}`
              : `Applied ${result.applied?.length ?? 0} · drafts ${result.emailsDrafted ?? 0} · sent ${result.emailsReplied ?? 0}${statsLine}`,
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
