import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { TagPill } from "@/components/ui/TagPill";
import { getDb } from "@/db/client";
import { Link } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";
import { formatMoney } from "@/lib/decimal";
import { periodOf, today } from "@/lib/time-zone";
import { monthLabel } from "@/modules/month/format";
import { listMonths } from "@/modules/month/service";
import { formatDuration } from "@/modules/time/duration";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "month" });
  return { title: t("metaTitle") };
}

/** All months with entries or kits, newest first. Each opens its month page. */
export default async function MonthsPage({ params }: LocaleParams) {
  const locale = await localeFrom(params);
  await requirePageSession();
  const t = await getTranslations("month");
  const current = periodOf(today());
  const months = await listMonths(getDb(), current);

  return (
    <>
      <PageHeader label={t("label")} title={t("overviewTitle")} />
      <Card>
        <div
          aria-hidden="true"
          className="hidden grid-cols-[minmax(0,1fr)_6rem_8rem_12rem_1rem] gap-x-4 border-b border-border px-5 py-2 text-[0.75rem] text-text-tertiary sm:grid"
        >
          <span>{t("overview.month")}</span>
          <span className="text-right">{t("overview.billable")}</span>
          <span className="text-right">{t("overview.net")}</span>
          <span>{t("overview.invoices")}</span>
          <span />
        </div>
        <ul className="divide-y divide-border">
          {months.map((month) => (
            <li key={month.period}>
              <Link
                href={{ pathname: "/month/[period]", params: { period: month.period } }}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 text-sm transition-colors hover:bg-bg-tertiary/50 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_12rem_1rem]"
              >
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <span className="truncate">{monthLabel(month.period, locale)}</span>
                  {month.period === current ? <TagPill tone="info">{t("overview.current")}</TagPill> : null}
                </span>
                <span className="num text-right text-text-secondary">{formatDuration(month.billableMinutes)} h</span>
                <span className="num hidden text-right sm:block">{formatMoney(month.net, locale)}</span>
                <span className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
                  {month.kits > 0 ? (
                    <TagPill tone={month.invoiced === month.kits ? "success" : "default"}>
                      {t("overview.invoiced", { invoiced: month.invoiced, kits: month.kits })}
                    </TagPill>
                  ) : month.billableMinutes > 0 ? (
                    <span className="text-[0.8125rem] text-text-tertiary">{t("overview.noKits")}</span>
                  ) : null}
                  {month.stale > 0 ? <TagPill tone="warning">{t("overview.stale", { count: month.stale })}</TagPill> : null}
                  {month.report?.emailedAt ? <TagPill>{t("status.sent")}</TagPill> : null}
                </span>
                <ChevronRight size={16} aria-hidden="true" className="hidden text-text-tertiary sm:block" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
