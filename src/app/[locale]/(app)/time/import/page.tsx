import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { getDb } from "@/db/client";
import { Link } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";
import { projectOptions } from "@/modules/crm/service";
import { ClockifyImport } from "@/modules/time/components/ClockifyImport";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "timeImport" });
  return { title: t("metaTitle") };
}

export default async function ClockifyImportPage() {
  await requirePageSession();
  const t = await getTranslations("timeImport");
  const options = await projectOptions(getDb());
  return (
    <>
      <Link href="/time" className="mb-4 inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-text-primary">
        <ArrowLeft size={15} aria-hidden="true" />
        {t("back")}
      </Link>
      <PageHeader label={t("label")} title={t("title")}>
        <p className="max-w-2xl text-sm text-text-secondary">{t("intro")}</p>
      </PageHeader>
      <ClockifyImport options={options} />
    </>
  );
}
