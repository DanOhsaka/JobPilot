import { createHash } from "crypto";
import type { Application, EmailMessage } from "../types";

const NO_REPLY_LOCAL =
  /^(noreply|no[\._-]?reply|donot[\._-]?reply|do[\._-]?not[\._-]?reply|mailer[\._-]?daemon|mailerdaemon|bounce|bounces|postmaster|notifications?|notify|automated|auto[\._-]?notify|robot|bots?|daemon|newsletter|updates?|alerts?|system)$/i;

const NO_REPLY_IN_ADDRESS =
  /noreply|no[\._-]?reply|donot[\._-]?reply|do[\._-]?not[\._-]?reply|mailer[\._-]?daemon|mailerdaemon/i;

const CAREERS_FROM =
  /\b(careers|recruiting|talent|jobs|hr|hiring|people|staffing)@/i;

const RECRUITER_FROM_HINT =
  /\b(recruiter|recruiting|talent\s*(partner|acquisition|team)?|sourcer|staffing|hiring\s*manager)\b/i;

const JOB_SIGNAL =
  /\b(interview|phone\s*screen|onsite|panel\s*interview|coding\s*challenge|take[\s-]?home|assessment|hackerrank|codility|availability|calendly|schedule\s+(a\s+)?(call|interview|meeting)|intro\s+call|next\s+steps|offer\s+letter|application\s+for|thanks?\s+for\s+applying|your\s+application)\b/i;

const ACTIONABLE_ASK =
  /\?|please\s+(reply|respond|confirm|share|provide|let\s+us\s+know|send|complete|schedule|book)|could\s+you\s+(share|confirm|provide|send|let\s+us\s+know)|are\s+you\s+available|what\s+times?\s+work/i;

const ATS_AUTO_ACK =
  /\b(application\s+(has\s+been\s+)?received|we\s+(have\s+)?received\s+your\s+application|thanks?\s+for\s+(your\s+)?applying|thank\s+you\s+for\s+(your\s+)?application|your\s+application\s+(has\s+been|was)\s+(successfully\s+)?submitted|no\s+(further\s+)?action\s+(is\s+)?(needed|required)|we'?ll\s+be\s+in\s+touch|we\s+will\s+be\s+in\s+touch\s+if)\b/i;

const STOP_COMPANY_WORDS = new Set([
  "inc",
  "llc",
  "ltd",
  "corp",
  "the",
  "and",
  "company",
  "co",
  "group",
  "labs",
  "lab",
  "technologies",
  "technology",
  "tech",
  "software",
  "systems",
  "solutions",
  "services",
  "international",
]);

export function extractEmailAddress(from: string): string | null {
  const match = from.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/);
  return match?.[0]?.toLowerCase() ?? null;
}

/** True when a reply would bounce or never reach a human. */
export function isNoReplyAddress(from: string): boolean {
  const addr = extractEmailAddress(from);
  const hay = (addr || from).toLowerCase();
  if (NO_REPLY_IN_ADDRESS.test(hay)) return true;
  if (addr) {
    const local = addr.split("@")[0] || "";
    if (NO_REPLY_LOCAL.test(local)) return true;
    if (/^notifications?@/i.test(addr)) return true;
  }
  return false;
}

function extractHostname(url: string): string | null {
  try {
    const parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

function companyTokens(company: string): string[] {
  return company
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP_COMPANY_WORDS.has(t));
}

function hasActionableAsk(subject: string, body: string): boolean {
  const hay = `${subject}\n${body}`;
  if (ACTIONABLE_ASK.test(hay)) return true;
  return /\b(availability|schedule|interview|phone\s*screen|coding\s*challenge|assessment|take[\s-]?home|time\s*slot|calendly)\b/i.test(
    hay
  );
}

function isAtsAutoAck(subject: string, body: string): boolean {
  const hay = `${subject}\n${body}`;
  if (!ATS_AUTO_ACK.test(hay)) return false;
  return !hasActionableAsk(subject, body);
}

function looksLikeHumanRecruiter(from: string): boolean {
  if (isNoReplyAddress(from)) return false;
  if (CAREERS_FROM.test(from) || RECRUITER_FROM_HINT.test(from)) return true;
  const addr = extractEmailAddress(from);
  if (!addr) return false;
  const local = addr.split("@")[0] || "";
  // Person-shaped local part (firstname.lastname) rather than role mailbox only
  return /^[a-z]+[._-][a-z]+/.test(local) && !NO_REPLY_LOCAL.test(local);
}

type MatchResult = { app: Application; score: number };

function scoreApplicationMatch(
  app: Application,
  subject: string,
  body: string,
  from: string
): number {
  const hay = `${subject} ${body} ${from}`.toLowerCase();
  const fromAddr = extractEmailAddress(from);
  const fromDomain = fromAddr?.split("@")[1] ?? null;
  let score = 0;

  const company = app.company.trim();
  if (company.length > 2 && hay.includes(company.toLowerCase())) {
    score += 4;
  } else {
    const tokens = companyTokens(company);
    const hit = tokens.filter((t) => hay.includes(t)).length;
    if (tokens.length > 0 && hit >= Math.min(2, tokens.length)) score += 3;
    else if (hit === 1 && tokens[0] && tokens[0].length >= 5) score += 2;
  }

  const title = app.title.trim().toLowerCase();
  if (title.length > 3 && hay.includes(title)) {
    score += 3;
  } else {
    const titleParts = title
      .split(/\s+/)
      .filter((p) => p.length > 3 && !["senior", "junior", "staff", "lead"].includes(p));
    const titleHits = titleParts.filter((p) => hay.includes(p)).length;
    if (titleHits >= 2) score += 2;
  }

  if (app.confirmationId) {
    const conf = app.confirmationId.toLowerCase();
    if (conf.length >= 4 && hay.includes(conf)) score += 5;
  }

  const applyHost = extractHostname(app.url);
  if (applyHost && fromDomain) {
    if (fromDomain === applyHost || fromDomain.endsWith(`.${applyHost}`)) {
      score += 3;
    } else {
      // e.g. jobs.company.com apply URL vs recruiting@company.com
      const applyRoot = applyHost.split(".").slice(-2).join(".");
      const fromRoot = fromDomain.split(".").slice(-2).join(".");
      if (applyRoot.length > 3 && applyRoot === fromRoot) score += 3;
    }
  }

  // Company slug in sender domain (acme.com / mail.acme.io)
  const slug = companyTokens(company).join("");
  if (slug.length >= 4 && fromDomain && fromDomain.replace(/\./g, "").includes(slug)) {
    score += 2;
  }

  return score;
}

/**
 * Prefer tracked applications: company/title, apply-domain, confirmation IDs.
 * Requires a meaningful overlap (score >= 2) so short generic title fragments alone don't match.
 */
export function matchApplication(
  applications: Application[],
  subject: string,
  body: string,
  from: string
): Application | undefined {
  let best: MatchResult | undefined;
  for (const app of applications) {
    const score = scoreApplicationMatch(app, subject, body, from);
    if (score < 2) continue;
    if (!best || score > best.score) best = { app, score };
  }
  return best?.app;
}

/**
 * Strict inbox gate: keep matched application mail, or unmatched threads that
 * clearly look like a human recruiter asking for a real reply.
 */
export function looksJobRelated(
  subject: string,
  body: string,
  from: string,
  applications: Application[] = []
): boolean {
  if (matchApplication(applications, subject, body, from)) return true;

  // Unmatched noise: skip noreply / ATS blasts with no ask
  if (isNoReplyAddress(from)) return false;
  if (isAtsAutoAck(subject, body)) return false;

  const hay = `${subject}\n${body}\n${from}`;
  const jobSignal = JOB_SIGNAL.test(hay) || CAREERS_FROM.test(from);
  if (!jobSignal) return false;

  // Only surface unmatched mail when a human reply is actually needed
  return (
    looksLikeHumanRecruiter(from) &&
    hasActionableAsk(subject, body) &&
    !isNoReplyAddress(from)
  );
}

/**
 * Never true for noreply senders. ATS “application received” acks are FYI
 * unless they contain an actionable ask.
 */
export function needsResponse(
  subject: string,
  body: string,
  from = ""
): boolean {
  if (from && isNoReplyAddress(from)) return false;
  if (isAtsAutoAck(subject, body)) return false;
  return hasActionableAsk(subject, body);
}

export type GmailCredentials = {
  user: string;
  appPassword: string;
};

export function resolveGmailCredentials(settings: {
  gmailUser?: string;
  gmailAppPassword?: string;
}): GmailCredentials | null {
  const user = (process.env.GMAIL_USER || settings.gmailUser || "").trim();
  const appPassword = (
    process.env.GMAIL_APP_PASSWORD ||
    settings.gmailAppPassword ||
    ""
  )
    .trim()
    .replace(/\s+/g, "");
  if (!user || !appPassword) return null;
  return { user, appPassword };
}

export async function fetchJobEmailsFromGmail(
  credentials: GmailCredentials,
  applications: Application[],
  existingIds: Set<string>
): Promise<EmailMessage[]> {
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");

  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: {
      user: credentials.user,
      pass: credentials.appPassword,
    },
    logger: false,
  });

  const collected: EmailMessage[] = [];

  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 14);
      const uids = await client.search({ since });
      const recent = (uids || []).slice(-40);

      for await (const msg of client.fetch(recent, {
        uid: true,
        envelope: true,
        source: true,
      })) {
        if (!msg.source) continue;
        const parsed = await simpleParser(msg.source);
        const subject = parsed.subject || "(no subject)";
        const from =
          parsed.from?.text ||
          msg.envelope?.from?.map((f) => f.address).join(", ") ||
          "unknown";
        const body = (parsed.text || parsed.html || "")
          .toString()
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        const receivedAt = new Date(
          parsed.date || msg.envelope?.date || Date.now()
        ).toISOString();

        if (!looksJobRelated(subject, body, from, applications)) continue;

        const id = createHash("sha1")
          .update(`${msg.uid}|${subject}|${from}|${receivedAt}`)
          .digest("hex");
        if (existingIds.has(id)) continue;

        const app = matchApplication(applications, subject, body, from);
        const replyNeeded = needsResponse(subject, body, from);

        collected.push({
          id,
          threadId: String(msg.uid),
          from,
          to: credentials.user,
          subject,
          snippet: body.slice(0, 160),
          body: body.slice(0, 8000),
          receivedAt,
          applicationId: app?.id,
          company: app?.company,
          needsResponse: replyNeeded,
          responded: false,
          labels: [
            "INBOX",
            "JOB_APPLICATION",
            ...(app ? ["MATCHED_APPLICATION"] : ["UNMATCHED_RECRUITER"]),
            ...(replyNeeded ? ["NEEDS_REPLY"] : ["FYI"]),
            "GMAIL",
          ],
        });
      }
    } finally {
      lock.release();
    }
  } finally {
    try {
      await client.logout();
    } catch {
      // ignore
    }
  }

  return collected.sort(
    (a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt)
  );
}

export type GmailAttachment = {
  filename: string;
  content: string;
  contentType?: string;
};

export async function sendGmailMail(options: {
  credentials: GmailCredentials;
  to: string;
  subject: string;
  body: string;
  /** Optional CC (e.g. self) — still lands in Sent via SMTP. */
  cc?: string;
  attachments?: GmailAttachment[];
}): Promise<void> {
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: options.credentials.user,
      pass: options.credentials.appPassword,
    },
  });

  await transport.sendMail({
    from: options.credentials.user,
    to: options.to,
    cc: options.cc,
    subject: options.subject,
    text: options.body,
    attachments: options.attachments?.map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: a.contentType || "text/plain; charset=utf-8",
    })),
  });
}

export async function sendGmailReply(options: {
  credentials: GmailCredentials;
  to: string;
  subject: string;
  body: string;
}): Promise<void> {
  if (isNoReplyAddress(options.to)) {
    throw new Error(
      `Refusing to send to no-reply address: ${extractEmailAddress(options.to) || options.to}`
    );
  }

  const subject = options.subject.toLowerCase().startsWith("re:")
    ? options.subject
    : `Re: ${options.subject}`;

  await sendGmailMail({
    credentials: options.credentials,
    to: options.to,
    subject,
    body: options.body,
  });
}

/**
 * Email cover letter + tailored resume to the user's own inbox so phone/laptop
 * Gmail shows them (also appears under Sent because we SMTP as the same account).
 */
export async function emailApplicationPacketToSelf(options: {
  credentials: GmailCredentials;
  title: string;
  company: string;
  url: string;
  coverLetter: string;
  tailoredResume: string;
  resumeFileName?: string;
}): Promise<void> {
  const safeCompany = options.company.replace(/[^\w.-]+/g, "_").slice(0, 40);
  const subject = `Cover letter: ${options.title} @ ${options.company}`;
  const body = [
    `ApplyPilot saved your application materials for ${options.title} at ${options.company}.`,
    "",
    `Apply URL: ${options.url}`,
    "",
    "— Cover letter —",
    "",
    options.coverLetter,
    "",
    "— Tailored resume (also attached) —",
    "",
    options.tailoredResume.slice(0, 12_000),
    options.tailoredResume.length > 12_000 ? "\n…(truncated in body; full text attached)" : "",
  ].join("\n");

  await sendGmailMail({
    credentials: options.credentials,
    to: options.credentials.user,
    subject,
    body,
    attachments: [
      {
        filename: `cover-letter-${safeCompany}.txt`,
        content: options.coverLetter,
      },
      {
        filename: `tailored-resume-${safeCompany}.txt`,
        content: options.tailoredResume,
      },
    ],
  });
}
