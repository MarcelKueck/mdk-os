import type { Metadata } from "next";
import { redirect as nextRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/AuthCard";
import { safeNextPath } from "@/components/auth/auth-errors";
import { LoginForm } from "@/components/auth/LoginForm";
import { getPathname, redirect } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { countUsers } from "@/lib/auth/auth";
import { getSession } from "@/lib/auth/session";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "auth.login" });
  return { title: t("metaTitle") };
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const locale = await localeFrom(params);
  const { next } = await searchParams;
  const target = safeNextPath(next, getPathname({ locale, href: "/time" }));

  const session = await getSession();
  if (session?.user.twoFactorEnabled) return nextRedirect(target);
  if (session) return redirect({ href: "/two-factor", locale });
  if ((await countUsers()) === 0) return redirect({ href: "/setup", locale });

  const t = await getTranslations({ locale, namespace: "auth.login" });
  return (
    <AuthCard label="MDK OS" title={t("title")} intro={t("intro")}>
      <LoginForm next={target} />
    </AuthCard>
  );
}
