#!/usr/bin/env node
/**
 * Terminal entry point for ApplyPilot automation.
 *
 * Usage:
 *   npm run automate
 *   node scripts/run-automation.mjs
 *   node scripts/run-automation.mjs --base http://127.0.0.1:43127
 */

const baseArg = process.argv.find((a) => a.startsWith("--base="));
const base =
  baseArg?.slice("--base=".length) ||
  process.env.APPLYPILOT_URL ||
  "http://127.0.0.1:43127";

async function main() {
  const url = `${base.replace(/\/$/, "")}/api/automation/run`;
  process.stdout.write(`Running ApplyPilot automation against ${url}\n`);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Automation failed (${res.status}): ${text}`);
  }

  const result = await res.json();
  console.log(
    JSON.stringify(
      {
        summary: result.summary,
        searched: result.searched,
        applied: result.applied?.map((a) => ({
          company: a.company,
          title: a.title,
          status: a.status,
          confirmationId: a.confirmationId,
        })),
        skipped: result.skipped,
        skipBreakdown: result.skipBreakdown,
        emailsNeedingResponse: result.emailsNeedingResponse,
        emailsReplied: result.emailsReplied,
        notifications: result.notifications?.map((n) => n.title),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
