import { ChevronRight } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Card, CardHeader } from "@/components/ui/Card";
import { ColorDot } from "@/components/ui/ColorDot";
import { NoValue } from "@/components/ui/NoValue";
import { TagPill } from "@/components/ui/TagPill";
import { Link } from "@/i18n/navigation";
import { plainDateInstant } from "@/lib/dates";
import { formatDecimal, formatMoney } from "@/lib/decimal";
import type { Language } from "@/lib/languages";
import { formatDuration } from "@/modules/time/duration";
import { sumDecimals } from "../calc";
import type { MonthSummary } from "../service";

/**
 * The hours summary: one row per project, grouped by client, with the
 * client's net, VAT and gross the way Lexware calculates them. A row opens
 * its entries. Non-billable hours follow below.
 */

// On a phone: project, billed hours and net. The tracked sum is in the figures above.
const GRID = "grid grid-cols-[minmax(0,1fr)_4rem_6.5rem] items-center gap-x-3 sm:grid-cols-[minmax(0,1fr)_4rem_4.5rem_5rem_5.5rem_7rem]";

export async function HoursSummary({ summary, locale }: { summary: MonthSummary; locale: Language }) {
  const t = await getTranslations("month.summary");
  const format = await getFormatter();
  const money = (value: string) => formatMoney(value, locale);
  // The billed hours are the sum of the positions' quantities, as on the invoices.
  const billedHours = sumDecimals(summary.clients.flatMap((c) => c.positions.map((p) => p.quantity)));
  const day = (date: string) => format.dateTime(plainDateInstant(date), { weekday: "short", day: "2-digit", month: "2-digit" });

  return (
    <Card>
      <CardHeader title={t("title")} />
      {summary.clients.length === 0 && summary.nonBillable.length === 0 ? (
        <p className="px-5 py-4 text-sm text-text-tertiary">{t("empty")}</p>
      ) : (
        <div className="text-sm">
          <div className={`${GRID} border-b border-border px-5 py-2 text-[0.75rem] text-text-tertiary`} aria-hidden="true">
            <span>{t("project")}</span>
            <span className="hidden text-right sm:block">{t("entries")}</span>
            <span className="hidden text-right sm:block">{t("tracked")}</span>
            <span className="text-right">{t("billed")}</span>
            <span className="hidden text-right sm:block">{t("rate")}</span>
            <span className="text-right">{t("net")}</span>
          </div>

          {summary.clients.map((client) => (
            <section key={client.clientId} aria-label={client.clientName} className="border-b border-border">
              <div className="flex items-center gap-2 px-5 pb-1 pt-3">
                <ColorDot color={client.clientColor} />
                <h3 className="truncate font-semibold">{client.clientName}</h3>
                {client.invoiceNumber ? <TagPill tone="success">{client.invoiceNumber}</TagPill> : null}
              </div>
              <ul>
                {client.positions.map((position) => (
                  <li key={position.projectId}>
                    <details className="group">
                      <summary className={`${GRID} cursor-pointer list-none px-5 py-1.5 hover:bg-bg-tertiary/50`}>
                        <span className="flex min-w-0 items-center gap-2">
                          <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-text-tertiary transition-transform group-open:rotate-90" />
                          <span className="truncate">{position.projectName}</span>
                        </span>
                        <span className="num hidden text-right text-text-secondary sm:block">{position.entries.length}</span>
                        <span className="num hidden text-right text-text-secondary sm:block">{formatDuration(position.trackedMinutes)}</span>
                        <span className="num text-right">{formatDecimal(position.quantity, locale)}</span>
                        <span className="num hidden text-right text-text-secondary sm:block">
                          {position.rate ? (
                            formatDecimal(position.rate, locale)
                          ) : (
                            <span className="whitespace-nowrap font-sans text-[0.75rem] text-warning">{t("noRate")}</span>
                          )}
                        </span>
                        <span className="num text-right">{position.net ? money(position.net) : <NoValue />}</span>
                      </summary>
                      <ul className="mx-5 mb-2 flex flex-col gap-1 border-l border-border py-1 pl-4 text-[0.8125rem]">
                        {position.entries.map((entry) => (
                          <li key={entry.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] gap-2">
                            <Link
                              href={{ pathname: "/time", query: { from: entry.date, to: entry.date } }}
                              className="num text-text-tertiary hover:text-text-primary"
                            >
                              {day(entry.date)}
                            </Link>
                            <span className="truncate text-text-secondary" title={entry.description}>
                              {entry.description || <NoValue />}
                            </span>
                            <span className="num text-right text-text-secondary">{formatDuration(entry.minutes)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 px-5 pb-3 pt-1 text-[0.8125rem] text-text-secondary">
                {client.totals ? (
                  <>
                    <span>
                      {t("netLabel")} <span className="num text-text-primary">{money(client.totals.net)}</span>
                    </span>
                    <span>
                      {t("vatLabel")} <span className="num text-text-primary">{money(client.totals.vat)}</span>
                    </span>
                    <span>
                      {t("grossLabel")} <span className="num font-medium text-text-primary">{money(client.totals.gross)}</span>
                    </span>
                  </>
                ) : (
                  <span className="text-warning">{t("incomplete")}</span>
                )}
              </div>
            </section>
          ))}

          {summary.clients.length > 0 ? (
            <div className="border-b border-border bg-bg-tertiary/40">
              <div className={`${GRID} px-5 py-2.5 font-semibold`}>
                <span>{t("total")}</span>
                <span className="hidden sm:block" />
                <span className="num hidden text-right sm:block">{formatDuration(summary.totals.trackedMinutes)}</span>
                <span className="num text-right">{formatDecimal(billedHours, locale)}</span>
                <span className="hidden sm:block" />
                <span className="num text-right">{money(summary.totals.net)}</span>
              </div>
              <p className="flex flex-wrap justify-end gap-x-4 px-5 pb-2.5 text-[0.8125rem] text-text-secondary">
                <span>
                  {t("vatLabel")} <span className="num text-text-primary">{money(summary.totals.vat)}</span>
                </span>
                <span>
                  {t("grossLabel")} <span className="num font-medium text-text-primary">{money(summary.totals.gross)}</span>
                </span>
                {!summary.totals.complete ? <span className="text-warning">{t("incompleteTotal")}</span> : null}
              </p>
            </div>
          ) : null}

          {summary.nonBillable.length > 0 ? (
            <section aria-label={t("nonBillable")} className="px-5 py-3">
              <h3 className="mono-label mb-2 text-text-tertiary">{t("nonBillable")}</h3>
              <ul className="flex flex-col gap-1.5">
                {summary.nonBillable.map((row) => (
                  <li key={row.projectId ?? "none"} className="flex items-center gap-2 text-text-secondary">
                    {row.color ? <ColorDot color={row.color} /> : <span className="inline-block h-2.5 w-2.5" />}
                    <span className="min-w-0 flex-1 truncate">
                      {row.projectId ? `${row.clientName} · ${row.projectName}` : t("noProject")}
                    </span>
                    <span className="num text-text-tertiary">{t("entryCount", { count: row.entries })}</span>
                    <span className="num w-16 text-right">{formatDuration(row.minutes)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </Card>
  );
}
