import type { Metadata } from "next";
import { FolderKanban } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "projects" });
  return { title: t("metaTitle") };
}

export default async function ProjectsPage() {
  await requirePageSession();
  const t = await getTranslations("projects");
  return (
    <>
      <PageHeader label={t("label")} title={t("title")} />
      <EmptyState icon={<FolderKanban size={28} />} title={t("emptyTitle")} body={t("emptyBody")} />
    </>
  );
}
