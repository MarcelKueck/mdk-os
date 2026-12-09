import { appLink, emailButton, emailDocument, emailFormatter, emailParagraph, emailTranslator, escapeHtml, EMAIL_COLORS } from "@/lib/email";
import type { Language } from "@/lib/languages";

/** The warning for a timer that has been running longer than the setting allows. */

export type ForgottenTimerEmailInput = {
  locale: Language;
  startedAt: Date;
  /** Whole hours the timer has been running. */
  hours: number;
  /** The setting: warn after this many hours. */
  thresholdHours: number;
  description: string;
  projectName: string | null;
  clientName: string | null;
  baseUrl: string;
};

export function forgottenTimerEmail(input: ForgottenTimerEmailInput): { subject: string; text: string; html: string } {
  const { locale, baseUrl } = input;
  const t = emailTranslator(locale, "email.forgottenTimer");
  const format = emailFormatter(locale);
  const start = format.dateTime(input.startedAt, { dateStyle: "full", timeStyle: "short" });
  const timeUrl = appLink(baseUrl, locale, "/time");
  const settingsUrl = appLink(baseUrl, locale, "/settings");

  const subject = t("subject", { hours: input.hours });
  const body = t("body", { start, hours: input.hours });
  const entry = t("entry", { description: input.description.trim() || t("noDescription") });
  const project = t("project", {
    project: input.projectName ? `${input.clientName ? `${input.clientName} · ` : ""}${input.projectName}` : t("noProject"),
  });

  const text = [
    t("heading"),
    "",
    body,
    entry,
    project,
    "",
    t("hint"),
    "",
    `${t("open")}: ${timeUrl}`,
    "",
    "--",
    t.markup("footer", { hours: input.thresholdHours, settings: (chunks) => `${chunks} (${settingsUrl})` }),
  ].join("\n");

  const link = (chunks: string) => `<a href="${escapeHtml(settingsUrl)}" style="color:${EMAIL_COLORS.tertiary};">${chunks}</a>`;
  const html = emailDocument({
    lang: locale,
    title: subject,
    preheader: body,
    label: t("label"),
    heading: t("heading"),
    content: [
      emailParagraph(escapeHtml(body)),
      emailParagraph(`${escapeHtml(entry)}<br>${escapeHtml(project)}`, { tone: "secondary", size: 14 }),
      emailParagraph(escapeHtml(t("hint"))),
      emailButton(timeUrl, t("open")),
    ].join("\n"),
    footer: t.markup("footer", { hours: input.thresholdHours, settings: link }),
  });

  return { subject, text, html };
}
