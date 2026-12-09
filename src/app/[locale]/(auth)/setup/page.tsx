import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/AuthCard";
import { SetupForm } from "@/components/auth/SetupForm";
import { getPathname, redirect } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { countUsers } from "@/lib/auth/auth";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "auth.setup" });
  return { title: t("metaTitle") };
}

/** First run only: creates the single account. Once it exists, this page sends to login. */
export default async function SetupPage({ params }: LocaleParams) {
  const locale = await localeFrom(params);
  if ((await countUsers()) > 0) return redirect({ href: "/login", locale });

  const t = await getTranslations({ locale, namespace: "auth.setup" });
  return (
    <AuthCard label="MDK OS" title={t("title")} intro={t("intro")}>
      <SetupForm
        tokenRequired={Boolean(process.env.SETUP_TOKEN)}
        next={getPathname({ locale, href: "/two-factor" })}
      />
    </AuthCard>
  );
}
