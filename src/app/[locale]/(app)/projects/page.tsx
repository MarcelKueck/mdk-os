import type { Metadata } from "next";
import { FolderKanban } from "lucide-react";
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
import { periodOf, periodRange, today } from "@/lib/time-zone";
import { BudgetBar } from "@/modules/crm/components/BudgetBar";
import { NewProjectButton } from "@/modules/crm/components/CrmActions";
import { listClients, listProjects, type ProjectWithClient } from "@/modules/crm/service";
import { formatDuration } from "@/modules/time/duration";
import { trackedMinutesBy } from "@/modules/time/service";

type Props = LocaleParams & { searchParams: Promise<{ archived?: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "projects" });
  return { title: t("metaTitle") };
}

export default async function ProjectsPage({ params, searchParams }: Props) {
  const locale = await localeFrom(params);
  await requirePageSession();
  const t = await getTranslations("projects");
  const te = await getTranslations("enums");
  const showArchived = (await searchParams).archived === "1";
  const db = getDb();
  const [projects, clients, monthMinutes, totalMinutes] = await Promise.all([
    listProjects(db, { includeArchived: showArchived }),
    listClients(db, { includeArchived: true }),
    trackedMinutesBy(db, "project", periodRange(periodOf(today()))),
    trackedMinutesBy(db, "project"),
  ]);

  // Grouped by client, in the order the service returns (client name, then project name).
  const groups: { client: ProjectWithClient["client"]; projects: ProjectWithClient[] }[] = [];
  for (const project of projects) {
    const last = groups.at(-1);
    if (last?.client.id === project.client.id) last.projects.push(project);
    else groups.push({ client: project.client, projects: [project] });
  }

  return (
    <>
      <PageHeader
        label={t("label")}
        title={t("title")}
        actions={
          <>
            <Link
              href={showArchived ? "/projects" : { pathname: "/projects", query: { archived: "1" } }}
              className="text-link text-sm text-text-secondary"
            >
              {showArchived ? t("hideArchived") : t("showArchived")}
            </Link>
            <NewProjectButton clients={clients} openAfterCreate />
          </>
        }
      />
      {projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban size={28} />}
          title={t("emptyTitle")}
          body={clients.length === 0 ? t("emptyBodyNoClients") : t("emptyBody")}
          action={
            clients.length === 0 ? (
              <Link href="/clients" className="text-link text-sm">
                {t("toClients")}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border bg-bg-secondary">
          <table className="w-full text-sm sm:min-w-[44rem]">
            <thead>
              <tr className="border-b border-border text-left">
                <th scope="col" className="mono-label px-5 py-3 font-medium text-text-tertiary">{t("columns.name")}</th>
                <th scope="col" className="mono-label hidden px-3 py-3 font-medium text-text-tertiary sm:table-cell">{t("columns.status")}</th>
                <th scope="col" className="mono-label hidden px-3 py-3 text-right font-medium text-text-tertiary md:table-cell">{t("columns.rate")}</th>
                <th scope="col" className="mono-label hidden w-48 px-3 py-3 font-medium text-text-tertiary lg:table-cell">{t("columns.budget")}</th>
                <th scope="col" className="mono-label px-3 py-3 text-right font-medium text-text-tertiary">{t("columns.month")}</th>
                <th scope="col" className="mono-label hidden px-5 py-3 text-right font-medium text-text-tertiary sm:table-cell">{t("columns.total")}</th>
              </tr>
            </thead>
            {groups.map(({ client, projects: clientProjects }) => (
              <tbody key={client.id} className="divide-y divide-border border-b border-border last:border-b-0">
                <tr className="bg-bg-primary/30">
                  <th scope="rowgroup" colSpan={6} className="px-5 py-2 text-left">
                    <Link
                      href={{ pathname: "/clients/[id]", params: { id: client.id } }}
                      className="mono-label inline-flex items-center gap-2 text-text-secondary hover:text-text-primary"
                    >
                      <ColorDot color={client.color} className="h-2 w-2" />
                      {client.name}
                    </Link>
                  </th>
                </tr>
                {clientProjects.map((project) => {
                  const used = totalMinutes.get(project.id) ?? 0;
                  return (
                    <tr key={project.id} className={`transition-colors hover:bg-bg-tertiary/50 ${project.archived ? "text-text-tertiary" : ""}`}>
                      <td className="px-5 py-3">
                        <Link
                          href={{ pathname: "/projects/[id]", params: { id: project.id } }}
                          className="flex items-center gap-2.5 font-medium hover:underline hover:decoration-text-tertiary hover:underline-offset-4"
                        >
                          <ColorDot color={project.displayColor} />
                          <span className="truncate">{project.name}</span>
                          {project.archived ? <TagPill>{t("archived")}</TagPill> : null}
                        </Link>
                      </td>
                      <td className="hidden px-3 py-3 sm:table-cell">
                        <span className="flex flex-wrap gap-1.5">
                          <TagPill tone={project.status === "active" ? "success" : "default"}>{te(`projectStatus.${project.status}`)}</TagPill>
                          {!project.billableDefault ? <TagPill>{t("notBillable")}</TagPill> : null}
                        </span>
                      </td>
                      <td className={`num hidden px-3 py-3 text-right md:table-cell ${project.hourlyRate ? "" : "text-text-tertiary"}`}>
                        {project.rate ? formatMoney(project.rate, locale) : <NoValue />}
                      </td>
                      <td className="hidden px-3 py-3 lg:table-cell">
                        {project.budgetHours ? (
                          <BudgetBar
                            compact
                            usedMinutes={used}
                            budgetHours={project.budgetHours}
                            label={t("budgetLabel", { name: project.name })}
                          />
                        ) : (
                          <NoValue />
                        )}
                      </td>
                      <td className="num px-3 py-3 text-right">{formatDuration(monthMinutes.get(project.id) ?? 0)}</td>
                      <td className="num hidden px-5 py-3 text-right sm:table-cell">{formatDuration(used)}</td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </>
  );
}
