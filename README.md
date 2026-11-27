# ApplyPilot

Personal job-application tracker: search matching jobs, auto-apply, document every application on a dashboard, watch Gmail for recruiter mail that needs a reply, and draft responses for you to approve.

Built for one person — your hunt, your timeline, your inbox. Demo mode ships with a local job board and simulated recruiter inbox so the full pipeline works without API keys.

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:43127](http://127.0.0.1:43127).

### Terminal automation

With the dev server running:

```bash
npm run automate
```

That hits `POST /api/automation/run`, which:

1. Scores openings against your profile
2. Applies to the top matches (respecting max/run + min score)
3. Documents each step on the application timeline
4. Notifies when applications are submitted
5. Scans Gmail (demo inbox) for threads that need a response
6. Drafts/sends replies and updates application status

## What you can see

- **Applications** — filterable list with live status, timeline, cover letter, notes
- **Search** — ranked openings and which ones already got applications
- **Gmail** — recruiter threads, drafts, one-click send
- **Settings** — profile, auto-apply limits, auto-reply vs approval mode, notifications
- **Alerts** — submission and email notifications

## Prompt for your AI / terminal

Use this when you want another agent or shell session to drive ApplyPilot:

```text
Run ApplyPilot automation against the local server at http://127.0.0.1:43127.
1) Ensure `npm run dev` is up on port 43127.
2) Execute `npm run automate` (or POST /api/automation/run).
3) Summarize which jobs were applied to, confirmation IDs, emails that needed replies, and whether replies were sent.
4) If I ask “show my applications”, fetch GET /api/applications and present status, company, title, last update, and timeline highlights.
5) If I ask about Gmail, fetch GET /api/emails?needsResponse=true and show subjects that still need attention.
Do not invent applications — only report store/API data.
```

## Notes

- Persistence lives in `data/store.json` (created on first request).
- Toggle **Require reply approval** in Settings if you want drafts instead of auto-send.
- Real LinkedIn/Indeed/Gmail OAuth connectors can plug into the same automation cycle later; demo mode is intentional so the product works immediately.
