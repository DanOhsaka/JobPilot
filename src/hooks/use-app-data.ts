"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearClientCache,
  isSeedLike,
  readClientCache,
  shouldPreferClientCache,
  writeClientCache,
} from "@/lib/client-cache";
import type { AppData, AutomationSettings, UserProfile } from "@/lib/types";

function stripPersistenceMeta(json: AppData & { _persistence?: unknown }): AppData {
  const { _persistence: _, ...rest } = json;
  return rest;
}

export function useAppData(pollMs = 2500) {
  const [data, setData] = useState<AppData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const hydrateAttempted = useRef(false);
  const hydrating = useRef(false);

  const applyData = useCallback((next: AppData, persistLocal = true) => {
    setData(next);
    if (!persistLocal) return;
    // Never clobber a real local cache with ephemeral seed from a cold start.
    if (isSeedLike(next)) {
      const existing = readClientCache();
      if (existing && !isSeedLike(existing)) return;
    }
    writeClientCache(next);
  }, []);

  const pushLocalToServer = useCallback(async (local: AppData) => {
    if (hydrating.current) return;
    hydrating.current = true;
    try {
      const res = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(local),
      });
      if (!res.ok) throw new Error("Failed to restore state");
      const json = stripPersistenceMeta((await res.json()) as AppData);
      applyData(json);
    } catch (err) {
      console.warn("Could not rehydrate server from localStorage", err);
      // Still show local data in the UI so refresh keeps settings visible.
      applyData(local);
    } finally {
      hydrating.current = false;
    }
  }, [applyData]);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load state");
      const json = stripPersistenceMeta((await res.json()) as AppData);
      const local = readClientCache();

      if (
        local &&
        shouldPreferClientCache(json, local) &&
        !hydrateAttempted.current
      ) {
        hydrateAttempted.current = true;
        applyData(local);
        void pushLocalToServer(local);
      } else if (local && shouldPreferClientCache(json, local) && hydrating.current) {
        // Keep showing local while restore is in flight.
        applyData(local);
      } else {
        applyData(json);
      }
      setError(null);
    } catch (err) {
      const local = readClientCache();
      if (local) {
        applyData(local);
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load");
      }
    } finally {
      setLoading(false);
    }
  }, [applyData, pushLocalToServer]);

  useEffect(() => {
    // Paint from localStorage immediately so hard refresh doesn't flash seed.
    const local = readClientCache();
    if (local && !isSeedLike(local)) {
      setData(local);
      setLoading(false);
    }
    void refresh();
    const id = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(id);
  }, [refresh, pollMs]);

  const runAutomation = useCallback(async () => {
    setRunning(true);
    const controller = new AbortController();
    // Prevent "Running…" forever when Gmail/search hangs (Vercel cold start, IMAP).
    const timeoutId = window.setTimeout(() => controller.abort(), 100_000);
    try {
      const res = await fetch("/api/automation/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text || "Automation failed");
      }
      // Parse before refresh so a slow poll can't leave us without a result payload.
      const result = await res.json();
      try {
        await refresh();
      } catch (refreshErr) {
        console.warn("Post-automation refresh failed", refreshErr);
      }
      return result;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new Error(
          "Automation timed out after 100s — check Gmail credentials or try again. Running state cleared."
        );
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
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
      const saved = (await res.json()) as {
        settings: AutomationSettings;
        profile: UserProfile;
      };
      // Optimistically merge into local cache so hard refresh keeps the save
      // even if the serverless memory store dies before the next poll.
      setData((prev) => {
        if (!prev) return prev;
        const next: AppData = {
          ...prev,
          settings: saved.settings,
          profile: saved.profile,
          savedAt: new Date().toISOString(),
        };
        writeClientCache(next);
        return next;
      });
      hydrateAttempted.current = false;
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
    clearClientCache();
    hydrateAttempted.current = false;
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
