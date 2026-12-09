import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { GlobalTemplates, TemplateOverrides, type ScopeChoice, type TemplateRow } from "@/components/settings/TemplateEditor";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { getDb } from "@/db/client";
import { Link } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";
import { listTemplateRows } from "@/lib/templates";
import { listClients, listProjects } from "@/modules/crm/service";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "templates" });
  return { title: t("metaTitle") };
}

/** The template editor: every fixed text of the invoice kit, globally and per client or project. */
export default async function TextsPage({ params }: LocaleParams) {
  await localeFrom(params);
  await requirePageSession();
  const t = await getTranslations("templates");
  const db = getDb();
  const [rows, clients, projects] = await Promise.all([
    listTemplateRows(db),
    listClients(db, { includeArchived: true }),
    listProjects(db, { includeArchived: true }),
  ]);
  const templateRows: TemplateRow[] = rows.map((r) => ({
    id: r.id,
    key: r.key as TemplateRow["key"],
    language: r.language,
    body: r.body,
    clientId: r.clientId,
    projectId: r.projectId,
  }));
  const scopes: ScopeChoice[] = [
    ...clients.map((c) => ({ id: c.id, kind: "client" as const, label: c.name })),
    ...projects.map((p) => ({ id: p.id, kind: "project" as const, label: `${p.client.name} · ${p.name}` })),
  ];

  return (
    <>
      <PageHeader label={t("label")} title={t("title")}>
        <p className="max-w-2xl text-sm text-text-secondary">{t("intro")}</p>
        <Link href="/settings" className="text-link text-[0.8125rem] text-text-tertiary">
          {t("back")}
        </Link>
      </PageHeader>
      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader title={t("globalTitle")} />
          <GlobalTemplates rows={templateRows} />
        </Card>
        <Card>
          <CardHeader title={t("overrides.title")} />
          <TemplateOverrides rows={templateRows} scopes={scopes} />
        </Card>
      </div>
    </>
  );
}
