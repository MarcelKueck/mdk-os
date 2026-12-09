import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Card, CardHeader } from "@/components/ui/Card";
import { ColorDot } from "@/components/ui/ColorDot";
import { PageHeader } from "@/components/ui/PageHeader";
import { Stat } from "@/components/ui/Stat";
import { TagPill } from "@/components/ui/TagPill";
import { NoValue } from "@/components/ui/NoValue";
import { getDb } from "@/db/client";
import { Link } from "@/i18n/navigation";
import { localeFrom } from "@/i18n/locale";
import { getSession, isFullyAuthenticated, requirePageSession } from "@/lib/auth/session";
import { plainDateInstant } from "@/lib/dates";
import { formatMoney } from "@/lib/decimal";
import { periodOf, periodRange, toLocalTime, today } from "@/lib/time-zone";
import { BudgetBar } from "@/modules/crm/components/BudgetBar";
import { ProjectActions } from "@/modules/crm/components/CrmActions";
import { getProject, listClients } from "@/modules/crm/service";
import { formatDuration } from "@/modules/time/duration";
import { recentEntries, trackedMinutes } from "@/modules/time/service";

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!isFullyAuthenticated(await getSession())) return {};
  const project = await getProject(getDb(), id);
  return { title: project?.name };
}

export default async function ProjectPage({ params }: Props) {
  const locale = await localeFrom(params);
  const { id } = await params;
  await requirePageSession();
  const db = getDb();
  const project = await getProject(db, id);
  if (!project) notFound();

  const t = await getTranslations("projects");
  const te = await getTranslations("enums");
  const format = await getFormatter();
  const date = today();
  const month = periodRange(periodOf(date));
  const year = { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
  const [monthTotals, yearTotals, allTotals, entries, clients] = await Promise.all([
    trackedMinutes(db, { projectId: id, ...month }),
    trackedMinutes(db, { projectId: id, ...year }),
    trackedMinutes(db, { projectId: id }),
    recentEntries(db, id, 10),
    listClients(db, { includeArchived: true }),
  ]);
  const empty = <NoValue />;

  const texts = [
    { key: "invoiceTitle", de: project.invoiceTitleDe, en: project.invoiceTitleEn },
    { key: "scopeNote", de: project.scopeNoteDe, en: project.scopeNoteEn },
    { key: "closingNote", de: project.closingNoteDe, en: project.closingNoteEn },
  ] as const;

  return (
    <>
      <PageHeader
        label={t("detail.label")}
        title={
          <span className="flex items-center gap-3">
            <ColorDot color={project.displayColor} className="h-3 w-3" />
            <span className="truncate">{project.name}</span>
          </span>
        }
        actions={<ProjectActions project={project} clients={clients} />}
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link
            href={{ pathname: "/clients/[id]", params: { id: project.client.id } }}
            className="text-link inline-flex items-center gap-2 text-text-secondary"
          >
            <ColorDot color={project.client.color} className="h-2 w-2" />
            {project.client.name}
          </Link>
          <TagPill tone={project.status === "active" ? "success" : "default"}>{te(`projectStatus.${project.status}`)}</TagPill>
          {project.archived ? <TagPill>{t("archived")}</TagPill> : null}
          {!project.billableDefault ? <TagPill>{t("notBillable")}</TagPill> : null}
        </div>
      </PageHeader>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("detail.hours")} />
          <dl className="grid grid-cols-3 gap-4 px-5 py-4">
            <Stat label={t("detail.thisMonth")} value={formatDuration(monthTotals.total)} sub={t("detail.billable", { hours: formatDuration(monthTotals.billable) })} />
            <Stat label={t("detail.thisYear")} value={formatDuration(yearTotals.total)} sub={t("detail.billable", { hours: formatDuration(yearTotals.billable) })} />
            <Stat label={t("detail.total")} value={formatDuration(allTotals.total)} sub={t("detail.billable", { hours: formatDuration(allTotals.billable) })} />
          </dl>
        </Card>

        <Card>
          <CardHeader title={t("detail.billing")} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 px-5 py-4 text-sm">
            <dt className="text-text-tertiary">{t("detail.rate")}</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2">
              {project.rate ? <span className="num whitespace-nowrap">{formatMoney(project.rate, locale)}</span> : empty}
              {project.rate && !project.hourlyRate ? <span className="text-xs text-text-tertiary">{t("detail.fromClient")}</span> : null}
            </dd>
            <dt className="text-text-tertiary">{t("fields.billableDefault")}</dt>
            <dd>{project.billableDefault ? t("detail.yes") : t("detail.no")}</dd>
            <dt className="text-text-tertiary">{t("detail.budget")}</dt>
            <dd>
              {project.budgetHours ? (
                <BudgetBar usedMinutes={allTotals.total} budgetHours={project.budgetHours} label={t("budgetLabel", { name: project.name })} />
              ) : (
                empty
              )}
            </dd>
          </dl>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title={t("detail.recent")}
            actions={
              <Link href={{ pathname: "/time", query: { projectId: project.id, from: "2000-01-01" } }} className="text-link text-xs text-text-secondary">
                {t("detail.allEntries")}
              </Link>
            }
          />
          {entries.length === 0 ? (
            <p className="px-5 py-4 text-sm text-text-tertiary">{t("detail.noEntries")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-baseline gap-3 px-5 py-2.5 text-sm">
                  <span className="num w-14 shrink-0 text-xs text-text-tertiary">
                    {format.dateTime(plainDateInstant(entry.localDate), { day: "2-digit", month: "2-digit" })}
                  </span>
                  <span className={`min-w-0 flex-1 truncate ${entry.description ? "" : "text-text-tertiary"}`}>
                    {entry.description || t("detail.noDescription")}
                  </span>
                  <span className="num hidden text-xs text-text-tertiary sm:inline">
                    {entry.startedAt && entry.endedAt ? `${toLocalTime(entry.startedAt)}–${toLocalTime(entry.endedAt)}` : ""}
                  </span>
                  <span className="num w-12 shrink-0 text-right">{formatDuration(entry.durationMinutes ?? 0)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t("detail.texts")} />
          <div className="grid gap-px bg-border sm:grid-cols-2">
            {(["de", "en"] as const).map((language) => (
              <div key={language} lang={language} className="flex flex-col gap-4 bg-bg-secondary px-5 py-4">
                <p className="mono-label text-text-tertiary">{te(`language.${language}`)}</p>
                {texts.map((text) => (
                  <div key={text.key} className="flex flex-col gap-1">
                    <p className="text-[0.8125rem] text-text-tertiary">{t(`detail.${text.key}`)}</p>
                    <p className={`whitespace-pre-line text-sm ${text[language] ? "" : "text-text-tertiary"}`}>{text[language] ?? "—"}</p>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
