import type { Metadata } from "next";
import { headers } from "next/headers";
import { getFormatter, getTranslations } from "next-intl/server";
import { ChangePasswordForm } from "@/components/settings/ChangePasswordForm";
import { SessionList, type SessionRow } from "@/components/settings/SessionList";
import { TwoFactorManage } from "@/components/settings/TwoFactorManage";
import { LocaleToggle } from "@/components/shell/LocaleToggle";
import { ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { TagPill } from "@/components/ui/TagPill";
import { getPathname } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { auth } from "@/lib/auth/auth";
import { requirePageSession } from "@/lib/auth/session";
import { connectionStatus } from "@/lib/connections";
import { describeUserAgent } from "@/lib/user-agent";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "settings" });
  return { title: t("metaTitle") };
}

export default async function SettingsPage({ params }: LocaleParams) {
  const locale = await localeFrom(params);
  const session = await requirePageSession();
  const t = await getTranslations("settings");
  const format = await getFormatter();

  const sessions = await auth.api.listSessions({ headers: await headers() });
  const rows: SessionRow[] = sessions
    .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((s) => ({
      token: s.token,
      device: describeUserAgent(s.userAgent),
      ipAddress: s.ipAddress ?? null,
      created: format.dateTime(s.createdAt, { dateStyle: "medium", timeStyle: "short" }),
      expires: format.dateTime(s.expiresAt, { dateStyle: "medium" }),
      current: s.token === session.session.token,
    }));

  const connections = connectionStatus();

  return (
    <>
      <PageHeader label={t("label")} title={t("title")} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("account.title")} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 px-5 py-4 text-sm">
            <dt className="text-text-tertiary">{t("account.name")}</dt>
            <dd>{session.user.name}</dd>
            <dt className="text-text-tertiary">{t("account.email")}</dt>
            <dd className="truncate">{session.user.email}</dd>
            <dt className="self-center text-text-tertiary">{t("language.interface")}</dt>
            <dd>
              <LocaleToggle />
            </dd>
          </dl>
        </Card>

        <Card>
          <CardHeader title={t("connections.title")} />
          <div className="flex flex-col gap-3 px-5 py-4">
            <p className="text-sm text-text-secondary">{t("connections.intro")}</p>
            <ul className="flex flex-col gap-2 text-sm">
              {(["lexware", "claude", "email"] as const).map((key) => (
                <li key={key} className="flex items-center justify-between gap-3">
                  <span>{t(`connections.${key}`)}</span>
                  <TagPill tone={connections[key] ? "success" : "default"}>
                    {connections[key] ? t("connections.connected") : t("connections.notConnected")}
                  </TagPill>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title={t("texts.title")} />
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p className="text-sm text-text-secondary">{t("texts.description")}</p>
            <ButtonLink href="/settings/texts" variant="secondary" size="sm">
              {t("texts.open")}
            </ButtonLink>
          </div>
        </Card>

        <Card>
          <CardHeader title={t("password.title")} />
          <div className="px-5 py-4">
            <ChangePasswordForm />
          </div>
        </Card>

        <Card>
          <CardHeader title={t("twoFactor.title")} />
          <div className="px-5 py-4">
            <TwoFactorManage setupPath={getPathname({ locale, href: "/two-factor" })} />
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title={t("sessions.title")} />
          <div className="px-5 py-4">
            <SessionList sessions={rows} />
          </div>
        </Card>
      </div>
      <p className="mt-6 text-sm text-text-tertiary">{t("later")}</p>
    </>
  );
}
