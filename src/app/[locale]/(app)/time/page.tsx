import type { Metadata } from "next";
import { Timer } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "time" });
  return { title: t("metaTitle") };
}

export default async function TimePage() {
  await requirePageSession();
  const t = await getTranslations("time");
  return (
    <>
      <PageHeader label={t("label")} title={t("title")} />
      <EmptyState icon={<Timer size={28} />} title={t("emptyTitle")} body={t("emptyBody")} />
    </>
  );
}
