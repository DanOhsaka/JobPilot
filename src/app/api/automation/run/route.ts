import { NextResponse } from "next/server";
import { runAutomationCycle } from "@/lib/automation";
import { mergeAppData } from "@/lib/merge-state";
import { readStore, updateStore } from "@/lib/store";
import type { AppData, AutomationSettings, UserProfile } from "@/lib/types";

/** Parallel multi-board search needs headroom on Vercel. */
export const maxDuration = 60;

type RunBody = Partial<AutomationSettings> & {
  settings?: Partial<AutomationSettings>;
  profile?: Partial<UserProfile>;
  clientState?: AppData;
};

export async function POST(request: Request) {
  let body: RunBody = {};
  try {
    body = (await request.json()) as RunBody;
  } catch {
    body = {};
  }

  const settingsPatch = body.settings;
  const profilePatch = body.profile;
  const clientState = body.clientState;

  // Restore Gmail / profile from the browser before applying so cold serverless
  // instances can SMTP cover-letter copies even when memory store is empty.
  if (clientState?.profile || settingsPatch || profilePatch) {
    await updateStore((data) => {
      let next = data;
      if (clientState?.profile && clientState?.settings) {
        next = mergeAppData(data, {
          ...data,
          profile: clientState.profile,
          settings: { ...data.settings, ...clientState.settings },
          applications: Array.isArray(clientState.applications)
            ? clientState.applications
            : data.applications,
          emails: Array.isArray(clientState.emails)
            ? clientState.emails
            : data.emails,
          notifications: Array.isArray(clientState.notifications)
            ? clientState.notifications
            : data.notifications,
          artifacts: clientState.artifacts ?? data.artifacts,
          savedAt: clientState.savedAt ?? data.savedAt,
        });
      }
      if (settingsPatch) {
        next = {
          ...next,
          settings: { ...next.settings, ...settingsPatch },
        };
      }
      if (profilePatch) {
        next = {
          ...next,
          profile: { ...next.profile, ...profilePatch },
        };
      }
      return next;
    });
  }

  const {
    settings: _s,
    profile: _p,
    clientState: _c,
    ...overrides
  } = body;

  const result = await runAutomationCycle(overrides);
  const state = await readStore();

  return NextResponse.json({
    ...result,
    // Full post-run snapshot so the client can merge without a racing GET.
    applications: state.applications,
    state,
  });
}
