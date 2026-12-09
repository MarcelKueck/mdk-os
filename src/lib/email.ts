import { createFormatter, createTranslator, type NamespaceKeys, type NestedKeyOf } from "next-intl";
import { routing, type AppPathname } from "@/i18n/routing";
import type { Language } from "@/lib/languages";
import { APP_TIME_ZONE } from "@/lib/time-zone";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/**
 * Building blocks for the app's emails: translations outside a request, links
 * back into the app and a plain HTML layout. Emails are light, table-based
 * and styled inline, so they read the same in every mail client; the text
 * part carries the same content.
 */

type Messages = typeof de;
const MESSAGES: Record<Language, Messages> = { de, en: en as Messages };

/** Translations for an email in the given language, e.g. emailTranslator("de", "email.monthEnd"). */
export function emailTranslator<const Namespace extends NamespaceKeys<Messages, NestedKeyOf<Messages>>>(
  locale: Language,
  namespace: Namespace,
) {
  return createTranslator({ locale, messages: MESSAGES[locale], namespace, timeZone: APP_TIME_ZONE });
}

export function emailFormatter(locale: Language) {
  return createFormatter({ locale, timeZone: APP_TIME_ZONE });
}

/** The app's public address from BETTER_AUTH_URL, without a trailing slash. */
export function appBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.BETTER_AUTH_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

/** An absolute link to a page of the app, with its localised path: /de/monat/2026-11. */
export function appLink(
  baseUrl: string,
  locale: Language,
  pathname: AppPathname,
  { params = {}, hash }: { params?: Record<string, string>; hash?: string } = {},
): string {
  const localized = routing.pathnames[pathname];
  let path: string = typeof localized === "string" ? localized : localized[locale];
  for (const [key, value] of Object.entries(params)) path = path.replace(`[${key}]`, encodeURIComponent(value));
  return `${baseUrl}/${locale}${path === "/" ? "" : path}${hash ? `#${hash}` : ""}`;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// --- HTML layout --------------------------------------------------------------------------

export const EMAIL_COLORS = {
  page: "#f4f5f7",
  card: "#ffffff",
  text: "#0a0e1a",
  secondary: "#4b5263",
  tertiary: "#7d8597",
  border: "#e3e6ec",
  warning: "#b45309",
  button: "#0a0e1a",
  buttonText: "#ffffff",
} as const;

const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";

/** A full HTML document around the content. `preheader` is the preview line mail clients show. */
export function emailDocument({
  lang,
  title,
  preheader,
  label,
  heading,
  content,
  footer,
}: {
  lang: Language;
  title: string;
  preheader: string;
  label: string;
  heading: string;
  content: string;
  footer: string;
}): string {
  const c = EMAIL_COLORS;
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${c.page};color:${c.text};font-family:${SANS};font-size:15px;line-height:1.5;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:${c.card};border:1px solid ${c.border};border-radius:16px;">
<tr><td style="padding:28px 28px 8px 28px;">
<div style="font-family:${MONO};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${c.tertiary};">${escapeHtml(label)}</div>
<h1 style="margin:6px 0 0 0;font-size:24px;line-height:1.25;font-weight:600;color:${c.text};">${escapeHtml(heading)}</h1>
</td></tr>
<tr><td style="padding:8px 28px 28px 28px;">
${content}
</td></tr>
</table>
<p style="max-width:640px;margin:16px auto 0 auto;font-size:12px;line-height:1.5;color:${c.tertiary};">${footer}</p>
</td></tr>
</table>
</body>
</html>`;
}

export function emailParagraph(html: string, { tone, size = 15 }: { tone?: "secondary" | "warning"; size?: number } = {}): string {
  const color = tone === "warning" ? EMAIL_COLORS.warning : tone === "secondary" ? EMAIL_COLORS.secondary : EMAIL_COLORS.text;
  return `<p style="margin:12px 0 0 0;font-size:${size}px;line-height:1.5;color:${color};">${html}</p>`;
}

export function emailHeading(text: string): string {
  return `<h2 style="margin:28px 0 0 0;font-size:17px;line-height:1.3;font-weight:600;color:${EMAIL_COLORS.text};">${escapeHtml(text)}</h2>`;
}

export function emailButton(href: string, label: string): string {
  const c = EMAIL_COLORS;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px 0 0 0;"><tr><td style="border-radius:999px;background:${c.button};"><a href="${escapeHtml(href)}" style="display:inline-block;padding:9px 18px;border-radius:999px;font-size:14px;font-weight:600;color:${c.buttonText};text-decoration:none;">${escapeHtml(label)}</a></td></tr></table>`;
}

export function emailLink(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="color:${EMAIL_COLORS.secondary};text-decoration:underline;">${escapeHtml(label)}</a>`;
}

/** Plain text block for the invoice texts: keeps line breaks, wraps long lines. */
export function emailPre(text: string): string {
  const c = EMAIL_COLORS;
  return `<pre style="margin:10px 0 0 0;padding:12px 14px;background:${c.page};border:1px solid ${c.border};border-radius:10px;font-family:${MONO};font-size:12px;line-height:1.55;color:${c.text};white-space:pre-wrap;word-break:break-word;">${escapeHtml(text)}</pre>`;
}
