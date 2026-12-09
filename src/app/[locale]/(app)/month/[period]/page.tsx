import type { Metadata } from "next";
import { CalendarCheck2, ChevronLeft, ChevronRight } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Card, CardHeader } from "@/components/ui/Card";
import { ColorDot } from "@/components/ui/ColorDot";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Stat } from "@/components/ui/Stat";
import { TagPill } from "@/components/ui/TagPill";
import { getDb } from "@/db/client";
import { Link } from "@/i18n/navigation";
import { localeFrom } from "@/i18n/locale";
import { aiKeyConfigured, effectiveModel } from "@/lib/ai";
import { getSession, isFullyAuthenticated, requirePageSession } from "@/lib/auth/session";
import { lexwareAppUrl, lexwareConfigured } from "@/lib/lexware";
import { formatDecimal, formatMoney } from "@/lib/decimal";
import { getSettings } from "@/lib/settings";
import { addPeriods, isPeriod } from "@/lib/time-zone";
import { sumDecimals } from "@/modules/month/calc";
import { CreateKitButton, GenerateAllButton } from "@/modules/month/components/GenerateButtons";
import { HoursSummary } from "@/modules/month/components/HoursSummary";
import { KitCard } from "@/modules/month/components/KitCard";
import { MonthChecks } from "@/modules/month/components/MonthChecks";
import { monthLabel } from "@/modules/month/format";
import { getMonth } from "@/modules/month/service";
import { formatDuration } from "@/modules/time/duration";

// Generating kits writes the AI descriptions, which can take a while.
export const maxDuration = 300;

type Props = { params: Promise<{ locale: string; period: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeFrom(params);
  const { period } = await params;
  const t = await getTranslations({ locale, namespace: "month" });
  if (!isPeriod(period) || !isFullyAuthenticated(await getSession())) return { title: t("metaTitle") };
  return { title: monthLabel(period, locale) };
}

export default async function MonthPage({ params }: Props) {
  const locale = await localeFrom(params);
  const { period } = await params;
  if (!isPeriod(period)) notFound();
  await requirePageSession();
  const t = await getTranslations("month");
  const format = await getFormatter();
  const db = getDb();
  const [month, settings] = await Promise.all([getMonth(db, period), getSettings(db)]);
  const { summary, report } = month;
  const aiReady = aiKeyConfigured() && Boolean(effectiveModel(settings["ai.model"]));
  const lexware = { connected: lexwareConfigured(), appUrl: lexwareAppUrl() };
  const generatable = month.withoutKit.filter((c) => !c.missingRate);
  const hasEntries = summary.clients.length > 0 || summary.nonBillable.length > 0;
  const billedHours = sumDecimals(summary.clients.flatMap((c) => c.positions.map((p) => p.quantity)));

  return (
    <>
      <PageHeader
        label={t("label")}
        title={monthLabel(period, locale)}
        actions={
          <>
            <Link
              href={{ pathname: "/month/[period]", params: { period: addPeriods(period, -1) } }}
              aria-label={t("previous")}
              title={t("previous")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </Link>
            <Link
              href={{ pathname: "/month/[period]", params: { period: addPeriods(period, 1) } }}
              aria-label={t("next")}
              title={t("next")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
            {generatable.length > 0 ? <GenerateAllButton period={period} count={generatable.length} /> : null}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/month" className="text-link text-[0.8125rem] text-text-tertiary">
            {t("allMonths")}
          </Link>
          {report ? <TagPill tone={report.status === "closed" ? "success" : "default"}>{t(`status.${report.status}`)}</TagPill> : null}
          {report?.emailedAt ? (
            <span className="text-[0.8125rem] text-text-tertiary">
              {t("emailedAt", { date: format.dateTime(report.emailedAt, { dateStyle: "medium", timeStyle: "short" }) })}
            </span>
          ) : null}
        </div>
      </PageHeader>

      {!hasEntries ? (
        <EmptyState icon={<CalendarCheck2 size={28} />} title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <div className="flex flex-col gap-5">
          <Card>
            <dl className="grid grid-cols-2 gap-4 px-5 py-4 sm:grid-cols-4">
              <Stat label={t("stats.tracked")} value={`${formatDuration(summary.totals.trackedMinutes)} h`} />
              <Stat label={t("stats.billed")} value={`${formatDecimal(billedHours, locale)} h`} />
              <Stat
                label={t("stats.net")}
                value={formatMoney(summary.totals.net, locale)}
                sub={summary.totals.complete ? t("stats.gross", { amount: formatMoney(summary.totals.gross, locale) }) : t("stats.incomplete")}
              />
              <Stat label={t("stats.nonBillable")} value={`${formatDuration(summary.totals.nonBillableMinutes)} h`} />
            </dl>
          </Card>

          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <HoursSummary summary={summary} locale={locale} />
            <MonthChecks checks={month.checks} />
          </div>

          <section aria-labelledby="kits-title" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-2 pt-2">
              <h2 id="kits-title" className="text-lg font-semibold tracking-tight">
                {t("kits.title")}
              </h2>
              {!aiReady ? <p className="text-[0.8125rem] text-text-tertiary">{t("kits.aiOff")}</p> : null}
            </div>

            {month.withoutKit.length > 0 ? (
              <Card>
                <CardHeader title={t("kits.withoutKit")} />
                <ul className="divide-y divide-border">
                  {month.withoutKit.map((client) => (
                    <li key={client.clientId} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                      <ColorDot color={client.clientColor} />
                      <span className="min-w-0 flex-1 truncate font-medium">{client.clientName}</span>
                      <span className="num text-text-secondary">{formatDuration(client.trackedMinutes)} h</span>
                      {client.missingRate ? <TagPill tone="warning">{t("kits.missingRate")}</TagPill> : null}
                      <CreateKitButton clientId={client.clientId} period={period} disabled={client.missingRate} />
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}

            {month.kits.map((kit) => (
              <KitCard key={kit.id} kit={kit} aiReady={aiReady} lexware={lexware} />
            ))}

            {month.kits.length === 0 && month.withoutKit.length === 0 ? (
              <p className="text-sm text-text-tertiary">{t("kits.none")}</p>
            ) : null}
          </section>
        </div>
      )}
    </>
  );
}
