# ApplyPilot (JobPilot)

Personal job-application automation: search matching new-grad / entry-level roles, apply with your resume, track every application timeline, keep the loop running for long periods, and watch Gmail for recruiter mail with context-aware reply drafts (approval before send by default).

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:43127](http://127.0.0.1:43127).

### One-shot automation

```bash
npm run automate
```

Or click **Run automation** in the UI.

### Continuous / long-running mode

1. Open **Settings** → turn on **Keep automation running**.
2. Set **Continuous interval (minutes)** (default 30) and **Max applications / day**.
3. Leave the ApplyPilot tab open — the browser timer re-runs search, apply, tracking, and Gmail watch.
4. On Vercel, `vercel.json` also schedules daily `GET /api/cron/tick` (Hobby plan limit; only runs when continuous mode is on, or pass `?force=1`).

Optional env for cron protection:

```
CRON_SECRET=your-secret
```

Call with `Authorization: Bearer …` or `?secret=…`.

### Gmail (real inbox)

1. Enable 2FA on Google → create an [App Password](https://myaccount.google.com/apppasswords).
2. In **Settings**, set **Gmail address** + **Gmail app password**, enable **Watch Gmail** and **Auto-reply emails**.
3. Leave **Require reply approval** on so drafts appear in the Gmail tab for you to edit/send.

For Vercel durability (recommended), set:

```
GMAIL_USER=you@gmail.com
GMAIL_APP_PASSWORD=xxxx-xxxx-xxxx-xxxx
```

Replies are drafted from email context (scheduling, assessment, interview, offer, materials, rejection, confirmation, general). With approval on, nothing is sent until you confirm **Send reply now** in the Gmail tab — that click uses real SMTP so the message shows in Gmail **Sent** on your phone/laptop.

### Cover letters in your Gmail + CSV

On each successful apply (with Gmail connected), ApplyPilot emails **you** the cover letter and tailored resume (subject like `Cover letter: {title} @ {company}`), so they appear in Inbox/Sent outside the app.

Locally, the same materials append to `data/applications-artifacts.csv`. On Vercel, download anytime via **Settings → Download cover letters CSV** or `GET /api/exports/cover-letters`.

## What each run does

1. Searches many public boards in parallel (timeout-safe), scored to your resume profile
2. Applies up to max/run and max/day, writing timeline events as it goes
3. Notifies on submit (including `N sources / M raw / K after filters` when nothing new matched)
4. Fetches job-related Gmail (IMAP) when credentials exist; demo inbox if Demo mode is on
5. Drafts (and optionally sends) context-aware replies; updates application status

## Job sources

Always-on public JSON / RSS (no keys):

| Source | Notes |
|---|---|
| **Remotive** | Remote software-dev category API |
| **RemoteOK** | Public JSON feed |
| **Jobicy** | Public jobs API, `geo=usa` |
| **Himalayas** | Public search API, United States |
| **We Work Remotely** | Programming RSS |
| **Arbeitnow** | Public API with remote + US-biased query |
| **Greenhouse** | Public board JSON for known tech employers |
| **Lever** | Public postings JSON for known tech employers |

Optional env keys (skipped cleanly when unset):

```
# USAJobs — https://developer.usajobs.gov/
USAJOBS_API_KEY=…
USAJOBS_USER_AGENT=you@email.com   # email used when requesting the key

# Adzuna — https://developer.adzuna.com/
ADZUNA_APP_ID=…
ADZUNA_APP_KEY=…

# Findwork — https://findwork.dev/developers/
FINDWORK_API_KEY=…
```

Queries bias toward Software Engineer / Backend / Full Stack / new grad + United States / Remote US, then Settings filters (SE titles, work mode, full-time, US-only, min match %) still apply. Results are deduped by URL and company+title.

## Honest limits

LinkedIn / Indeed (and CAPTCHA-gated apply forms) are **not** fully automatable from a Vercel / browserless deploy. ApplyPilot discovers openings from official public APIs, JSON boards, and RSS, applies where a direct apply URL / public path works, and always records the attempt so you can finish manual steps on LinkedIn/Indeed when needed.

## Persistence

| Environment | Behavior |
|---|---|
| **Local** | `data/store.json` on disk (survives restarts). |
| **Vercel / serverless** | In-memory + `/tmp` (ephemeral across cold starts). |
| **Browser** | After every successful save/load, profile, settings, resume, and app state are cached in `localStorage`. On hard refresh, if the server returns seed/empty data, the UI restores from that cache and **PUTs** it back to the server so automation in that browser session keeps working. |
| **Optional remote DB** | Set free Upstash Redis **or** Vercel KV env vars for server-side durability across cold starts (recommended for cron without an open tab): |

```
# Upstash Redis (free tier) — or Vercel KV (same API)
UPSTASH_REDIS_REST_URL=https://….upstash.io
UPSTASH_REDIS_REST_TOKEN=…

# alternatively:
KV_REST_API_URL=…
KV_REST_API_TOKEN=…
```

**Practical guidance for Vercel**

1. Save profile / Gmail / resume in Settings — hard refresh will keep them via browser `localStorage`.
2. Still set `GMAIL_USER` / `GMAIL_APP_PASSWORD` so **server cron** can watch Gmail when no browser is open.
3. Optionally add Upstash/KV so the server itself remembers applications and settings between cold starts.
