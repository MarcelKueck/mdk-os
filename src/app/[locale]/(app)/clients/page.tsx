import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ColorDot } from "@/components/ui/ColorDot";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { TagPill } from "@/components/ui/TagPill";
import { NoValue } from "@/components/ui/NoValue";
import { getDb } from "@/db/client";
import { Link } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";
import { formatMoney } from "@/lib/decimal";
import { getSettings } from "@/lib/settings";
import { periodOf, periodRange, today } from "@/lib/time-zone";
import { COLOR_PRESETS } from "@/modules/crm/colors";
import { NewClientButton } from "@/modules/crm/components/CrmActions";
import { listClients } from "@/modules/crm/service";
import { formatDuration } from "@/modules/time/duration";
import { trackedMinutesBy } from "@/modules/time/service";

type Props = LocaleParams & { searchParams: Promise<{ archived?: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "clients" });
  return { title: t("metaTitle") };
}

export default async function ClientsPage({ params, searchParams }: Props) {
  const locale = await localeFrom(params);
  await requirePageSession();
  const t = await getTranslations("clients");
  const showArchived = (await searchParams).archived === "1";
  const db = getDb();
  const month = periodRange(periodOf(today()));
  const [clients, settings, monthMinutes] = await Promise.all([
    listClients(db, { includeArchived: showArchived }),
    getSettings(db),
    trackedMinutesBy(db, "client", month),
  ]);
  const defaults = {
    paymentTermDays: settings["invoicing.paymentTermDays"],
    roundingRule: settings["invoicing.roundingRule"],
    invoiceLanguage: settings["language.defaultInvoiceLanguage"],
  };
  const nextColor = COLOR_PRESETS[clients.length % COLOR_PRESETS.length]!;

  return (
    <>
      <PageHeader
        label={t("label")}
        title={t("title")}
        actions={
          <>
            <Link
              href={showArchived ? "/clients" : { pathname: "/clients", query: { archived: "1" } }}
              className="text-link text-sm text-text-secondary"
            >
              {showArchived ? t("hideArchived") : t("showArchived")}
            </Link>
            <NewClientButton defaults={defaults} nextColor={nextColor} />
          </>
        }
      />
      {clients.length === 0 ? (
        <EmptyState icon={<Building2 size={28} />} title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border bg-bg-secondary">
          <table className="w-full text-sm sm:min-w-[40rem]">
            <thead>
              <tr className="border-b border-border text-left">
                <th scope="col" className="mono-label px-5 py-3 font-medium text-text-tertiary">{t("columns.name")}</th>
                <th scope="col" className="mono-label hidden px-3 py-3 font-medium text-text-tertiary sm:table-cell">{t("columns.customerNumber")}</th>
                <th scope="col" className="mono-label hidden px-3 py-3 text-right font-medium text-text-tertiary md:table-cell">{t("columns.rate")}</th>
                <th scope="col" className="mono-label hidden px-3 py-3 text-right font-medium text-text-tertiary sm:table-cell">{t("columns.projects")}</th>
                <th scope="col" className="mono-label px-5 py-3 text-right font-medium text-text-tertiary">{t("columns.month")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {clients.map((client) => (
                <tr key={client.id} className={`transition-colors hover:bg-bg-tertiary/50 ${client.archived ? "text-text-tertiary" : ""}`}>
                  <td className="px-5 py-3">
                    <Link
                      href={{ pathname: "/clients/[id]", params: { id: client.id } }}
                      className="flex items-center gap-2.5 font-medium hover:underline hover:decoration-text-tertiary hover:underline-offset-4"
                    >
                      <ColorDot color={client.color} />
                      <span className="truncate">{client.name}</span>
                      {client.archived ? <TagPill>{t("archived")}</TagPill> : null}
                    </Link>
                  </td>
                  <td className="num hidden px-3 py-3 text-text-secondary sm:table-cell">{client.customerNumber ?? <NoValue />}</td>
                  <td className="num hidden px-3 py-3 text-right md:table-cell">{client.defaultHourlyRate ? formatMoney(client.defaultHourlyRate, locale) : <NoValue />}</td>
                  <td className="num hidden px-3 py-3 text-right sm:table-cell">{client.activeProjects}</td>
                  <td className="num px-5 py-3 text-right">{formatDuration(monthMinutes.get(client.id) ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
