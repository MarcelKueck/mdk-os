import "server-only";
import nodemailer, { type SendMailOptions } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";

/**
 * Outgoing email behind a small interface with two implementations: SMTP,
 * which works with the Google Workspace account and an app password, and the
 * Resend HTTPS API for hosts that block SMTP. Credentials stay in the
 * environment; the settings page shows only which one is set up.
 *
 * SMTP_HOST wins when both are set.
 */

export type MailAttachment = { filename: string; content: string; contentType: string };

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: MailAttachment[];
};

export type MailTransport = "smtp" | "resend";

export interface Mailer {
  readonly transport: MailTransport;
  readonly from: string;
  send(message: MailMessage): Promise<void>;
}

export class MailError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MailError";
  }
}

type Env = Record<string, string | undefined>;

const value = (env: Env, key: string) => env[key]?.trim() || undefined;

/** The sender: MAIL_FROM, else the SMTP user. */
function sender(env: Env): string | undefined {
  return value(env, "MAIL_FROM") ?? value(env, "SMTP_USER");
}

/** Which transport the environment sets up, or null for none. */
export function mailTransport(env: Env = process.env): MailTransport | null {
  if (value(env, "SMTP_HOST") && sender(env)) return "smtp";
  if (value(env, "RESEND_API_KEY") && value(env, "MAIL_FROM")) return "resend";
  return null;
}

/** The mailer the environment sets up, or null when email is not configured. */
export function createMailer(env: Env = process.env): Mailer | null {
  switch (mailTransport(env)) {
    case "smtp":
      return createSmtpMailer(smtpOptions(env), sender(env)!);
    case "resend":
      return createResendMailer(value(env, "RESEND_API_KEY")!, value(env, "MAIL_FROM")!);
    default:
      return null;
  }
}

/**
 * SMTP settings: port 465 with TLS from the start unless SMTP_PORT says
 * otherwise; any other port must upgrade with STARTTLS before credentials
 * are sent. SMTP_SECURE=true or false overrides the guess from the port.
 */
export function smtpOptions(env: Env): SMTPTransport.Options {
  const port = Number(value(env, "SMTP_PORT") ?? 465);
  const secureSetting = value(env, "SMTP_SECURE");
  const secure = secureSetting ? secureSetting === "true" : port === 465;
  const user = value(env, "SMTP_USER");
  return {
    host: value(env, "SMTP_HOST"),
    port,
    secure,
    requireTLS: !secure && Boolean(user),
    auth: user ? { user, pass: env.SMTP_PASSWORD ?? "" } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  };
}

type SendMail = (mail: SendMailOptions) => Promise<unknown>;

export function createSmtpMailer(options: SMTPTransport.Options, from: string, sendMail?: SendMail): Mailer {
  const send: SendMail = sendMail ?? ((mail) => nodemailer.createTransport(options).sendMail(mail));
  return {
    transport: "smtp",
    from,
    async send(message) {
      try {
        await send({
          from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          attachments: message.attachments?.map((a) => ({
            filename: a.filename,
            content: a.content,
            contentType: a.contentType,
          })),
        });
      } catch (error) {
        throw new MailError(`SMTP delivery failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    },
  };
}

const RESEND_URL = "https://api.resend.com/emails";

export function createResendMailer(apiKey: string, from: string, fetchImpl: typeof fetch = fetch): Mailer {
  return {
    transport: "resend",
    from,
    async send(message) {
      let response: Response;
      try {
        response = await fetchImpl(RESEND_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
            // Resend takes attachments as base64 and derives the type from the file name.
            attachments: message.attachments?.map((a) => ({
              filename: a.filename,
              content: Buffer.from(a.content, "utf8").toString("base64"),
            })),
          }),
          signal: AbortSignal.timeout(30_000),
        });
      } catch (error) {
        throw new MailError(`Resend request failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new MailError(`Resend answered ${response.status}: ${body.slice(0, 300)}`);
      }
    },
  };
}
