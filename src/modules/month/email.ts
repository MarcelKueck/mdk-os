import { formatDecimal, formatMoney, type Decimal } from "@/lib/decimal";
import {
  appLink,
  EMAIL_COLORS,
  emailButton,
  emailDocument,
  emailFormatter,
  emailHeading,
  emailParagraph,
  emailPre,
  emailTranslator,
  escapeHtml,
  MONO,
} from "@/lib/email";
import type { Language } from "@/lib/languages";
import { formatDuration } from "@/modules/time/duration";
import { sumDecimals } from "./calc";
import type { BrickKey } from "./constants";
import { monthLabel, percentText } from "./format";
import type { ClientBilling, KitView, MonthChecks, MonthSummary } from "./service";
import { kitAsText } from "./text";

/**
 * The month-end summary email: hours per client and project, totals, the
 * open checks and one button per client that opens its invoice kit, as HTML
 * with a plain-text part, in the interface language. The invoice texts are
 * added as plain text when the setting asks for them.
 */

export type MonthEndEmailInput = {
  locale: Language;
  summary: MonthSummary;
  checks: MonthChecks;
  kits: Pick<KitView, "id" | "clientId" | "clientName" | "language" | "bricks">[];
  baseUrl: string;
  includeTexts: boolean;
  csvAttached: boolean;
  /** Sent from the settings to try the delivery. */
  test?: boolean;
};

export type RenderedEmail = { subject: string; text: string; html: string };

export function monthEndEmail(input: MonthEndEmailInput): RenderedEmail {
  const { locale, summary, checks, kits, baseUrl } = input;
  const t = emailTranslator(locale, "email.monthEnd");
  const tk = emailTranslator(locale, "kit");
  const format = emailFormatter(locale);
  const hours = (value: Decimal) => formatDecimal(value, locale);
  const money = (value: Decimal) => formatMoney(value, locale);
  const month = monthLabel(summary.period, locale);
  const billed = sumDecimals(summary.clients.flatMap((c) => c.positions.map((p) => p.quantity)));
  const { totals } = summary;

  const monthUrl = appLink(baseUrl, locale, "/month/[period]", { params: { period: summary.period } });
  const kitUrl = (clientId: string) => {
    const kit = kits.find((k) => k.clientId === clientId);
    return kit ? appLink(baseUrl, locale, "/month/[period]", { params: { period: summary.period }, hash: `kit-${kit.id}` }) : monthUrl;
  };
  const settingsUrl = appLink(baseUrl, locale, "/settings");

  let subject = t("subject", { month, hours: hours(billed), net: formatDecimal(totals.net, locale) });
  if (!totals.complete) subject = t("subjectIncomplete", { subject });
  if (input.test) subject = t("subjectTest", { subject });

  const lead = summary.clients.length > 0 ? t("lead", { billed: hours(billed), net: money(totals.net), gross: money(totals.gross) }) : t("leadEmpty");
  const hoursLine = t("hours", {
    tracked: formatDuration(totals.trackedMinutes),
    nonBillable: formatDuration(totals.nonBillableMinutes),
  });

  const clientTotals = (client: ClientBilling) =>
    client.totals
      ? t("totalsLine", {
          net: money(client.totals.net),
          vat: `${percentText(client.vatRatePercent, locale)} ${money(client.totals.vat)}`,
          gross: money(client.totals.gross),
        })
      : t("missingTotals");

  const checkLines: string[] = [];
  if (checks.runningTimer) {
    checkLines.push(t("runningTimer", { start: format.dateTime(checks.runningTimer.startedAt, { dateStyle: "medium", timeStyle: "short" }) }));
  }
  if (checks.noProject.length > 0) checkLines.push(t("noProjectCount", { count: checks.noProject.length }));
  if (checks.noDescription.length > 0) checkLines.push(t("noDescriptionCount", { count: checks.noDescription.length }));
  if (checks.overlaps.length > 0) checkLines.push(t("overlapsCount", { count: checks.overlaps.length }));
  if (checks.missingRate.length > 0) {
    checkLines.push(t("missingRate", { projects: checks.missingRate.map((p) => `${p.projectName} (${p.clientName})`).join(", ") }));
  }

  const nonBillableLines = summary.nonBillable.map((row) => ({
    name: row.projectName ? `${row.clientName ? `${row.clientName} · ` : ""}${row.projectName}` : t("noProject"),
    hours: formatDuration(row.minutes),
  }));

  const brickLabel = (key: BrickKey) => tk(`bricks.${key}`);
  const positionLabel = (n: number) => tk("position", { number: n });
  const texts = input.includeTexts
    ? kits
        .map((kit) => ({ client: kit.clientName, text: kitAsText(kit.bricks, kit.language, brickLabel, positionLabel) }))
        .filter((k) => k.text)
    : [];

  // --- Plain text -------------------------------------------------------------------------
  const text: string[] = [];
  if (input.test) text.push(t("testNote"), "");
  text.push(`${t("label")} ${month}`, "", lead, hoursLine);
  if (!totals.complete) text.push("", t("incomplete"));
  for (const client of summary.clients) {
    text.push("", client.invoiceNumber ? `${client.clientName} (${t("invoicedAs", { number: client.invoiceNumber })})` : client.clientName);
    for (const p of client.positions) {
      const values = { project: p.projectName, billed: hours(p.quantity), tracked: formatDuration(p.trackedMinutes) };
      text.push(`  ${p.rate && p.net ? t("projectLine", { ...values, rate: money(p.rate), net: money(p.net) }) : t("projectLineNoRate", values)}`);
    }
    text.push(`  ${clientTotals(client)}`, `  ${t("openKit", { client: client.clientName })}: ${kitUrl(client.clientId)}`);
  }
  if (summary.clients.length > 0) {
    text.push("", `${t("total")}: ${t("totalLine", { billed: hours(billed), net: money(totals.net), gross: money(totals.gross) })}`);
  }
  if (nonBillableLines.length > 0) {
    text.push("", t("nonBillable"), ...nonBillableLines.map((row) => `  ${row.name}: ${row.hours} h`));
  }
  text.push("", t("checks"), ...(checkLines.length > 0 ? checkLines.map((line) => `  ${line}`) : [`  ${t("checksOk")}`]));
  text.push("", `${t("openMonth")}: ${monthUrl}`);
  for (const kit of texts) text.push("", "", `${t("textsTitle", { client: kit.client })}`, "", kit.text);
  text.push("", "--");
  if (input.csvAttached) text.push(t("csvAttached"));
  text.push(t.markup("footer", { settings: (chunks) => `${chunks} (${settingsUrl})` }));

  // --- HTML -------------------------------------------------------------------------------
  const c = EMAIL_COLORS;
  const num = `font-family:${MONO};font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap;`;
  const cell = `padding:6px 0 6px 12px;border-top:1px solid ${c.border};vertical-align:top;`;
  const head = `padding:0 0 6px 12px;font-size:12px;font-weight:500;color:${c.tertiary};text-align:right;white-space:nowrap;`;
  const html: string[] = [];
  if (input.test) html.push(emailParagraph(escapeHtml(t("testNote")), { tone: "secondary", size: 13 }));
  html.push(emailParagraph(`<strong>${escapeHtml(lead)}</strong>`), emailParagraph(escapeHtml(hoursLine), { tone: "secondary", size: 14 }));
  if (!totals.complete) html.push(emailParagraph(escapeHtml(t("incomplete")), { tone: "warning", size: 14 }));

  for (const client of summary.clients) {
    const invoiced = client.invoiceNumber
      ? ` <span style="font-size:13px;font-weight:400;color:${c.secondary};">· ${escapeHtml(t("invoicedAs", { number: client.invoiceNumber }))}</span>`
      : "";
    const dot = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${escapeHtml(client.clientColor)};margin-right:8px;"></span>`;
    const rows = client.positions
      .map(
        (p) => `<tr>
<td style="${cell}padding-left:0;">${escapeHtml(p.projectName)}<div style="font-size:12px;color:${c.tertiary};">${escapeHtml(t("tracked", { tracked: formatDuration(p.trackedMinutes) }))}</div></td>
<td style="${cell}${num}">${escapeHtml(hours(p.quantity))}</td>
<td style="${cell}${num}">${p.rate ? escapeHtml(formatDecimal(p.rate, locale)) : `<span style="font-family:inherit;color:${c.warning};">${escapeHtml(t("noRate"))}</span>`}</td>
<td style="${cell}${num}">${p.net ? escapeHtml(formatDecimal(p.net, locale)) : "–"}</td>
</tr>`,
      )
      .join("\n");
    html.push(`<h2 style="margin:28px 0 8px 0;font-size:17px;line-height:1.3;font-weight:600;">${dot}${escapeHtml(client.clientName)}${invoiced}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.4;">
<tr><td style="${head}padding-left:0;text-align:left;">${escapeHtml(t("columns.project"))}</td><td style="${head}">${escapeHtml(t("columns.billed"))}</td><td style="${head}">${escapeHtml(t("columns.rate"))}</td><td style="${head}">${escapeHtml(t("columns.net"))}</td></tr>
${rows}
</table>
<p style="margin:8px 0 0 0;padding-top:8px;border-top:1px solid ${c.border};font-family:${MONO};font-size:13px;text-align:right;color:${client.totals ? c.text : c.warning};">${escapeHtml(clientTotals(client))}</p>
${emailButton(kitUrl(client.clientId), t("openKit", { client: client.clientName }))}`);
  }

  if (summary.clients.length > 0) {
    html.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:28px 0 0 0;border-top:2px solid ${c.text};font-size:15px;">
<tr><td style="padding:10px 0 0 0;font-weight:600;">${escapeHtml(t("total"))}</td><td style="padding:10px 0 0 12px;${num}font-weight:600;">${escapeHtml(t("totalLine", { billed: hours(billed), net: money(totals.net), gross: money(totals.gross) }))}</td></tr>
</table>`);
  }

  if (nonBillableLines.length > 0) {
    html.push(emailHeading(t("nonBillable")));
    html.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;font-size:14px;color:${c.secondary};">
${nonBillableLines.map((row) => `<tr><td style="padding:3px 0;">${escapeHtml(row.name)}</td><td style="padding:3px 0 3px 12px;${num}">${escapeHtml(row.hours)} h</td></tr>`).join("\n")}
</table>`);
  }

  html.push(emailHeading(t("checks")));
  html.push(
    checkLines.length > 0
      ? `<ul style="margin:8px 0 0 0;padding-left:20px;font-size:14px;color:${c.warning};">${checkLines.map((line) => `<li style="margin:3px 0;">${escapeHtml(line)}</li>`).join("")}</ul>`
      : emailParagraph(escapeHtml(t("checksOk")), { tone: "secondary", size: 14 }),
  );
  html.push(emailButton(monthUrl, t("openMonth")));

  for (const kit of texts) {
    html.push(emailHeading(t("textsTitle", { client: kit.client })), emailPre(kit.text));
  }

  const link = (chunks: string) => `<a href="${escapeHtml(settingsUrl)}" style="color:${c.tertiary};">${chunks}</a>`;
  const footer = [input.csvAttached ? escapeHtml(t("csvAttached")) : "", t.markup("footer", { settings: link })].filter(Boolean).join("<br>");

  return {
    subject,
    text: text.join("\n"),
    html: emailDocument({
      lang: locale,
      title: subject,
      preheader: lead,
      label: t("label"),
      heading: month,
      content: html.join("\n"),
      footer,
    }),
  };
}

/** The file name of the CSV attachment: zeiten_2026-11.csv or time_2026-11.csv. */
export function csvFileName(period: string, locale: Language): string {
  return emailTranslator(locale, "email.monthEnd")("csvName", { period });
}
