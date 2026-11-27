"use client";

import { useCallback, useEffect, useState } from "react";
import type { AppData, AutomationSettings, UserProfile } from "@/lib/types";

export function useAppData(pollMs = 2500) {
  const [data, setData] = useState<AppData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load state");
      const json = (await res.json()) as AppData;
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(id);
  }, [refresh, pollMs]);

  const runAutomation = useCallback(async () => {
    setRunning(true);
    try {
      const res = await fetch("/api/automation/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Automation failed");
      await refresh();
      return res.json();
    } finally {
      setRunning(false);
    }
  }, [refresh]);

  const saveSettings = useCallback(
    async (payload: {
      settings?: Partial<AutomationSettings>;
      profile?: Partial<UserProfile>;
    }) => {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed to save settings");
      await refresh();
    },
    [refresh]
  );

  const markNotificationsRead = useCallback(async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAllRead: true }),
    });
    await refresh();
  }, [refresh]);

  const respondToEmail = useCallback(
    async (id: string, opts?: { send?: boolean; customBody?: string }) => {
      const res = await fetch(`/api/emails/${id}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts ?? { send: true }),
      });
      if (!res.ok) throw new Error("Failed to respond");
      await refresh();
      return res.json();
    },
    [refresh]
  );

  const updateApplication = useCallback(
    async (payload: { id: string; status?: string; notes?: string }) => {
      const res = await fetch("/api/applications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed to update application");
      await refresh();
    },
    [refresh]
  );

  const resetDemo = useCallback(async () => {
    await fetch("/api/reset", { method: "POST" });
    await refresh();
  }, [refresh]);

  return {
    data,
    loading,
    error,
    running,
    refresh,
    runAutomation,
    saveSettings,
    markNotificationsRead,
    respondToEmail,
    updateApplication,
    resetDemo,
  };
}
