"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearClientCache,
  hasUserOwnedData,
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
  const [localSaveAt, setLocalSaveAt] = useState<string | null>(null);
  const hydrating = useRef(false);
  const lastPushedAt = useRef(0);

  const applyData = useCallback((next: AppData, persistLocal = true) => {
    // Never paint or cache ephemeral Alex Rivera seed over richer local data.
    if (isSeedLike(next)) {
      const existing = readClientCache();
      if (hasUserOwnedData(existing)) {
        setData(existing);
        setLocalSaveAt(existing!.savedAt ?? null);
        return;
      }
    }

    setData(next);
    if (!persistLocal) return;

    if (isSeedLike(next)) {
      const existing = readClientCache();
      if (hasUserOwnedData(existing)) return;
      // Don't persist pure seed — keeps first-visit empty so a later save wins.
      return;
    }

    writeClientCache(next);
    setLocalSaveAt(next.savedAt ?? new Date().toISOString());
  }, []);

  const pushLocalToServer = useCallback(
    async (local: AppData) => {
      if (hydrating.current) return;
      // Throttle restores so a flapping multi-instance fleet can't hammer PUT.
      const now = Date.now();
      if (now - lastPushedAt.current < 4000) return;
      lastPushedAt.current = now;
      hydrating.current = true;
      try {
        const res = await fetch("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(local),
        });
        if (!res.ok) throw new Error("Failed to restore state");
        const json = stripPersistenceMeta((await res.json()) as AppData);
        // Server may still be another cold instance later — keep local authoritative.
        if (hasUserOwnedData(json) || !hasUserOwnedData(local)) {
          applyData(json);
        } else {
          applyData(local);
        }
      } catch (err) {
        console.warn("Could not rehydrate server from localStorage", err);
        applyData(local);
      } finally {
        hydrating.current = false;
      }
    },
    [applyData]
  );

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load state");
      const json = stripPersistenceMeta((await res.json()) as AppData);
      const local = readClientCache();

      if (local && shouldPreferClientCache(json, local)) {
        applyData(local);
        void pushLocalToServer(local);
      } else if (isSeedLike(json) && hasUserOwnedData(local)) {
        applyData(local!);
        void pushLocalToServer(local!);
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
    if (hasUserOwnedData(local)) {
      setData(local);
      setLocalSaveAt(local!.savedAt ?? null);
      setLoading(false);
    }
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
      const result = await res.json();
      await refresh();
      // Re-read after refresh — ensure cache holds whatever the UI shows.
      const current = readClientCache();
      if (hasUserOwnedData(current)) writeClientCache(current!);
      return result;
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
      const saved = (await res.json()) as {
        settings: AutomationSettings;
        profile: UserProfile;
      };
      // Optimistically merge into local cache so hard refresh keeps the save
      // even if the serverless memory store dies before the next poll.
      const prev = readClientCache();
      const base = prev ?? data;
      if (base) {
        const next: AppData = {
          ...base,
          settings: saved.settings,
          profile: saved.profile,
          savedAt: new Date().toISOString(),
        };
        writeClientCache(next);
        setData(next);
        setLocalSaveAt(next.savedAt ?? new Date().toISOString());
        // Push full snapshot so other cold instances can catch up via remote/disk.
        void pushLocalToServer(next);
      }
      await refresh();
    },
    [data, pushLocalToServer, refresh]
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
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        email?: unknown;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to respond");
      }
      await refresh();
      return json;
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
    setLocalSaveAt(null);
    lastPushedAt.current = 0;
    await fetch("/api/reset", { method: "POST" });
    await refresh();
  }, [refresh]);

  return {
    data,
    loading,
    error,
    running,
    localSaveAt,
    persistedLocally: hasUserOwnedData(data) || Boolean(localSaveAt),
    refresh,
    runAutomation,
    saveSettings,
    markNotificationsRead,
    respondToEmail,
    updateApplication,
    resetDemo,
  };
}
