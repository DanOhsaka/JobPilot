import { createHash } from "crypto";
import type { Application, EmailMessage } from "../types";

function looksJobRelated(subject: string, body: string, from: string): boolean {
  const hay = `${subject} ${body} ${from}`.toLowerCase();
  return (
    /interview|application|applied|hiring|recruiter|talent|opportunity|role|position|offer|next steps|availability|schedule|coding challenge|assessment|greenhouse|lever|workday|indeed|linkedin/.test(
      hay
    ) || /careers@|recruiting@|talent@|jobs@|hr@/.test(hay)
  );
}

function needsResponse(subject: string, body: string): boolean {
  const hay = `${subject}\n${body}`.toLowerCase();
  if (/no reply|noreply|do not reply|automated message|application received|we received your application/.test(hay)) {
    // Confirmations usually don't need a reply unless they ask a question
    if (!/\?/.test(hay) && !/please (reply|respond|confirm|share|provide)/.test(hay)) {
      return false;
    }
  }
  return (
    /\?/.test(hay) ||
    /please (reply|respond|confirm|share|provide|let us know|send)/.test(hay) ||
    /availability|schedule|interview|call|phone screen|assessment|challenge|resume|portfolio/.test(hay)
  );
}

function matchApplication(
  applications: Application[],
  subject: string,
  body: string,
  from: string
): Application | undefined {
  const hay = `${subject} ${body} ${from}`.toLowerCase();
  return applications.find((app) => {
    const company = app.company.toLowerCase();
    const title = app.title.toLowerCase();
    return (
      (company.length > 2 && hay.includes(company)) ||
      (title.length > 3 && hay.includes(title))
    );
  });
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

        if (!looksJobRelated(subject, body, from)) continue;

        const id = createHash("sha1")
          .update(`${msg.uid}|${subject}|${from}|${receivedAt}`)
          .digest("hex");
        if (existingIds.has(id)) continue;

        const app = matchApplication(applications, subject, body, from);
        const replyNeeded = needsResponse(subject, body);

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
            ...(replyNeeded ? ["NEEDS_REPLY"] : []),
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

export async function sendGmailReply(options: {
  credentials: GmailCredentials;
  to: string;
  subject: string;
  body: string;
}): Promise<void> {
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: options.credentials.user,
      pass: options.credentials.appPassword,
    },
  });

  const subject = options.subject.toLowerCase().startsWith("re:")
    ? options.subject
    : `Re: ${options.subject}`;

  await transport.sendMail({
    from: options.credentials.user,
    to: options.to,
    subject,
    text: options.body,
  });
}
