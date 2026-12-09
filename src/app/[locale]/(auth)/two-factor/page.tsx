import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/AuthCard";
import { TwoFactorSetup } from "@/components/auth/TwoFactorSetup";
import { getPathname, redirect } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { getSession } from "@/lib/auth/session";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "auth.twoFactor" });
  return { title: t("metaTitle") };
}

/** Mandatory TOTP enrollment: the app opens only once two-factor login is active. */
export default async function TwoFactorPage({ params }: LocaleParams) {
  const locale = await localeFrom(params);
  const session = await getSession();
  if (!session) return redirect({ href: "/login", locale });
  if (session.user.twoFactorEnabled) return redirect({ href: "/time", locale });

  const t = await getTranslations({ locale, namespace: "auth.twoFactor" });
  return (
    <AuthCard label="MDK OS" title={t("title")} intro={t("intro")} wide>
      <TwoFactorSetup
        done={getPathname({ locale, href: "/time" })}
        loginPath={getPathname({ locale, href: "/login" })}
      />
    </AuthCard>
  );
}
