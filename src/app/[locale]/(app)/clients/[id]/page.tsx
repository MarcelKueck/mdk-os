import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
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
import { formatMoney } from "@/lib/decimal";
import { lexwareConfigured } from "@/lib/lexware";
import { getSettings } from "@/lib/settings";
import { periodOf, periodRange, today } from "@/lib/time-zone";
import { Contacts } from "@/modules/crm/components/Contacts";
import { ClientActions, NewProjectButton } from "@/modules/crm/components/CrmActions";
import { LexwareImportButton } from "@/modules/crm/components/LexwareImport";
import { effectiveColor, effectiveRate, getClient, listClients } from "@/modules/crm/service";
import { monthLabel } from "@/modules/month/format";
import { isLexwarePaid } from "@/modules/month/lexware-rules";
import { listClientKits } from "@/modules/month/service";
import { formatDuration } from "@/modules/time/duration";
import { trackedMinutes, trackedMinutesBy } from "@/modules/time/service";

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  // Names are client data: only for a logged-in session.
  if (!isFullyAuthenticated(await getSession())) return {};
  const detail = await getClient(getDb(), id);
  return { title: detail?.client.name };
}

export default async function ClientPage({ params }: Props) {
  const locale = await localeFrom(params);
  const { id } = await params;
  await requirePageSession();
  const db = getDb();
  const detail = await getClient(db, id);
  if (!detail) notFound();
  const { client, contacts, projects } = detail;

  const t = await getTranslations("clients");
  const te = await getTranslations("enums");
  const tp = await getTranslations("projects");
  const date = today();
  const month = periodRange(periodOf(date));
  const year = { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
  const [monthTotals, yearTotals, projectMinutes, settings, clientChoices, kits] = await Promise.all([
    trackedMinutes(db, { clientId: id, ...month }),
    trackedMinutes(db, { clientId: id, ...year }),
    trackedMinutesBy(db, "project"),
    getSettings(db),
    listClients(db, { includeArchived: true }),
    listClientKits(db, id),
  ]);
  const tk = await getTranslations("kit");
  const defaults = {
    paymentTermDays: settings["invoicing.paymentTermDays"],
    roundingRule: settings["invoicing.roundingRule"],
    invoiceLanguage: settings["language.defaultInvoiceLanguage"],
  };
  const orDefault = (value: string | null, fallback: string) =>
    value ?? <span className="text-text-tertiary">{t("detail.default", { value: fallback })}</span>;
  const empty = <NoValue />;

  return (
    <>
      <PageHeader
        label={t("detail.label")}
        title={
          <span className="flex items-center gap-3">
            <ColorDot color={client.color} className="h-3 w-3" />
            <span className="truncate">{client.name}</span>
          </span>
        }
        actions={<ClientActions client={client} defaults={defaults} hasProjects={projects.length > 0} />}
      >
        <div className="flex flex-wrap items-center gap-2">
          {client.archived ? <TagPill>{t("archived")}</TagPill> : null}
          {client.customerNumber ? <TagPill tone="info">{t("detail.customerNumber", { number: client.customerNumber })}</TagPill> : null}
          <TagPill>{te(`taxCase.${client.taxCase}`)}</TagPill>
        </div>
      </PageHeader>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title={t("detail.hours")} />
          <dl className="grid grid-cols-2 gap-4 px-5 py-4">
            <Stat
              label={t("detail.thisMonth")}
              value={`${formatDuration(monthTotals.total)} h`}
              sub={t("detail.billable", { hours: formatDuration(monthTotals.billable) })}
            />
            <Stat
              label={t("detail.thisYear")}
              value={`${formatDuration(yearTotals.total)} h`}
              sub={t("detail.billable", { hours: formatDuration(yearTotals.billable) })}
            />
          </dl>
        </Card>

        <Card>
          <CardHeader
            title={t("detail.masterData")}
            actions={
              lexwareConfigured() ? (
                <LexwareImportButton
                  client={{ id: client.id, name: client.name, customerNumber: client.customerNumber, lexwareContactId: client.lexwareContactId }}
                />
              ) : null
            }
          />
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 px-5 py-4 text-sm">
            <dt className="text-text-tertiary">{t("fields.legalForm")}</dt>
            <dd>{client.legalForm ?? empty}</dd>
            <dt className="text-text-tertiary">{t("fields.address")}</dt>
            <dd className="whitespace-pre-line">{client.address ?? empty}</dd>
            <dt className="text-text-tertiary">{t("fields.vatId")}</dt>
            <dd className="num">{client.vatId ?? empty}</dd>
            <dt className="text-text-tertiary">{t("fields.customerNumber")}</dt>
            <dd className="num">{client.customerNumber ?? empty}</dd>
            <dt className="text-text-tertiary">{t("lexware.row")}</dt>
            <dd>{client.lexwareContactId ? <TagPill tone="success">{t("lexware.linked")}</TagPill> : empty}</dd>
          </dl>
        </Card>

        <Card>
          <CardHeader title={t("detail.invoicing")} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 px-5 py-4 text-sm">
            <dt className="text-text-tertiary">{t("fields.invoiceLanguage")}</dt>
            <dd>{te(`language.${client.invoiceLanguage}`)}</dd>
            <dt className="text-text-tertiary">{t("fields.taxCase")}</dt>
            <dd>{te(`taxCase.${client.taxCase}`)}</dd>
            <dt className="text-text-tertiary">{t("detail.rate")}</dt>
            <dd className="num">{client.defaultHourlyRate ? formatMoney(client.defaultHourlyRate, locale) : empty}</dd>
            <dt className="text-text-tertiary">{t("detail.paymentTerm")}</dt>
            <dd>
              {orDefault(
                client.paymentTermDays === null ? null : t("detail.days", { days: client.paymentTermDays }),
                t("detail.days", { days: defaults.paymentTermDays }),
              )}
            </dd>
            <dt className="text-text-tertiary">{t("fields.roundingRule")}</dt>
            <dd>
              {orDefault(client.roundingRule ? te(`rounding.${client.roundingRule}`) : null, te(`rounding.${defaults.roundingRule}`))}
            </dd>
          </dl>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title={t("detail.projects")}
            actions={<NewProjectButton clients={clientChoices} clientId={client.id} variant="ghost" />}
          />
          {projects.length === 0 ? (
            <p className="px-5 py-4 text-sm text-text-tertiary">{t("detail.noProjects")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {projects.map((project) => {
                const rate = effectiveRate(project, client);
                return (
                  <li key={project.id}>
                    <Link
                      href={{ pathname: "/projects/[id]", params: { id: project.id } }}
                      className={`flex items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-bg-tertiary/50 ${project.archived ? "text-text-tertiary" : ""}`}
                    >
                      <ColorDot color={effectiveColor(project, client)} />
                      <span className="min-w-0 flex-1 truncate font-medium">{project.name}</span>
                      {project.archived ? <TagPill>{t("archived")}</TagPill> : null}
                      {project.status !== "active" ? <TagPill>{te(`projectStatus.${project.status}`)}</TagPill> : null}
                      {!project.billableDefault ? <TagPill>{tp("notBillable")}</TagPill> : null}
                      <span className="num hidden w-24 text-right text-text-secondary sm:inline">{rate ? formatMoney(rate, locale) : <NoValue />}</span>
                      <span className="num w-16 text-right">{formatDuration(projectMinutes.get(project.id) ?? 0)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t("detail.contacts")} />
          <Contacts clientId={client.id} contacts={contacts} />
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader title={t("detail.invoices")} />
          {kits.length === 0 ? (
            <p className="px-5 py-4 text-sm text-text-tertiary">{t("detail.noInvoices")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {kits.map((kit) => (
                <li key={kit.id}>
                  <Link
                    href={{ pathname: "/month/[period]", params: { period: kit.period } }}
                    className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-bg-tertiary/50"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{monthLabel(kit.period, locale)}</span>
                    {kit.stale && kit.status !== "invoiced" ? <TagPill tone="warning">{tk("stale")}</TagPill> : null}
                    {isLexwarePaid(kit.lexwareStatus) ? (
                      <TagPill tone="success">{tk("lexware.status.paid")}</TagPill>
                    ) : kit.lexwareStatus === "voided" ? (
                      <TagPill tone="warning">{tk("lexware.status.voided")}</TagPill>
                    ) : kit.lexwareStatus === "open" ? (
                      <TagPill>{tk("lexware.status.open")}</TagPill>
                    ) : null}
                    <TagPill tone={kit.status === "invoiced" ? "success" : kit.status === "ready" ? "info" : "default"}>
                      {kit.status === "invoiced" && kit.invoiceNumber ? kit.invoiceNumber : tk(`status.${kit.status}`)}
                    </TagPill>
                    <span className="num w-28 text-right text-text-secondary">
                      {kit.status === "invoiced" && kit.totalGross ? formatMoney(kit.totalGross, locale) : <NoValue />}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader title={t("fields.notes")} />
          <p className="whitespace-pre-line px-5 py-4 text-sm text-text-secondary">{client.notes ?? t("detail.noNotes")}</p>
        </Card>
      </div>
    </>
  );
}
