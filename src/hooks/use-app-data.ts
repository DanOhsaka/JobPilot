"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearClientCache,
  hasUserOwnedData,
  isSeedLike,
  readClientCache,
  reconcileClientAndServer,
  shouldPreferClientCache,
  writeClientCache,
} from "@/lib/client-cache";
import { mergeAppliedIntoData, mergeAppData } from "@/lib/merge-state";
import type {
  AppData,
  Application,
  AutomationSettings,
  UserProfile,
} from "@/lib/types";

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
  /** Skip one poll overwrite right after a successful automation merge. */
  const holdUntil = useRef(0);

  const applyData = useCallback((next: AppData, persistLocal = true) => {
    // Never paint or cache ephemeral Alex Rivera seed over richer local data.
    if (isSeedLike(next)) {
      const existing = readClientCache();
      if (hasUserOwnedData(existing)) {
        const merged = mergeAppData(existing!, next);
        setData(merged);
        setLocalSaveAt(merged.savedAt ?? null);
        writeClientCache(merged);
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
        // Server merges applications — keep the union authoritative locally.
        const merged = mergeAppData(local, json);
        applyData(merged);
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

      // Right after an automation run, don't let a lagging instance clobber
      // the merged local snapshot that already includes new applications.
      if (Date.now() < holdUntil.current && local && hasUserOwnedData(local)) {
        const localApps = local.applications?.length ?? 0;
        const serverApps = json.applications?.length ?? 0;
        if (localApps > serverApps) {
          applyData(reconcileClientAndServer(json, local));
          void pushLocalToServer(reconcileClientAndServer(json, local));
          setError(null);
          return;
        }
      }

      const reconciled = reconcileClientAndServer(json, local);
      applyData(reconciled);

      // If local had credentials/profile the server lacked, push the union back.
      if (
        local &&
        hasUserOwnedData(local) &&
        (shouldPreferClientCache(json, local) ||
          (isSeedLike(json) && hasUserOwnedData(local)) ||
          Boolean(local.settings?.gmailUser?.trim()) !==
            Boolean(json.settings?.gmailUser?.trim()) ||
          (local.applications?.length ?? 0) > (json.applications?.length ?? 0))
      ) {
        void pushLocalToServer(reconciled);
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
      // Restore Gmail + profile from localStorage onto the server before apply
      // so cold instances can SMTP self-email and keep user resume filters.
      const local = readClientCache() ?? data;
      if (local && hasUserOwnedData(local)) {
        lastPushedAt.current = 0;
        await pushLocalToServer(local);
      }

      const settingsPayload =
        local || data
          ? {
              settings: {
                gmailUser:
                  local?.settings?.gmailUser || data?.settings?.gmailUser,
                gmailAppPassword:
                  local?.settings?.gmailAppPassword ||
                  data?.settings?.gmailAppPassword,
              },
              profile: local?.profile || data?.profile,
              clientState: local ?? data ?? undefined,
            }
          : {};

      const res = await fetch("/api/automation/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settingsPayload),
      });
      if (!res.ok) throw new Error("Automation failed");
      const result = (await res.json()) as {
        applied?: Application[];
        notifications?: Array<{ type: string; title: string; body: string }>;
        applications?: Application[];
        state?: AppData;
        searched?: number;
        emailsReplied?: number;
        emailsDrafted?: number;
        emailsScanned?: number;
        emailsNeedingResponse?: number;
        continuousEnabled?: boolean;
        nextScheduledRun?: string;
        searchStats?: unknown;
        skipped?: number;
      };

      // Immediately merge returned applications into client + localStorage so a
      // lagging refresh cannot show the pre-run (smaller) cache.
      const base = readClientCache() ?? data;
      if (base) {
        const fromResult =
          result.state ??
          (result.applications
            ? { ...base, applications: result.applications }
            : null);
        let next = base;
        if (fromResult) {
          next = mergeAppData(base, stripPersistenceMeta(fromResult as AppData));
        }
        if (result.applied?.length) {
          next = mergeAppliedIntoData(next, result.applied);
        }
        if (result.nextScheduledRun !== undefined) {
          next = { ...next, nextScheduledRun: result.nextScheduledRun };
        }
        next = {
          ...next,
          lastAutomationRun: new Date().toISOString(),
          savedAt: new Date().toISOString(),
        };
        applyData(next);
        holdUntil.current = Date.now() + 8000;
        // Persist the richer snapshot so the next poll cannot shrink the list.
        lastPushedAt.current = 0;
        void pushLocalToServer(next);
      }

      await refresh();
      const current = readClientCache();
      if (hasUserOwnedData(current)) writeClientCache(current!);
      return result;
    } finally {
      setRunning(false);
    }
  }, [applyData, data, pushLocalToServer, refresh]);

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
        lastPushedAt.current = 0;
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
    holdUntil.current = 0;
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
