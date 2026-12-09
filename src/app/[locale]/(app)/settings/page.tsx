import type { Metadata } from "next";
import { headers } from "next/headers";
import { getFormatter, getTranslations } from "next-intl/server";
import { ChangePasswordForm } from "@/components/settings/ChangePasswordForm";
import { SessionList, type SessionRow } from "@/components/settings/SessionList";
import { LexwareCheckButton } from "@/components/settings/LexwareCheckButton";
import { SettingsForm, type SettingsField } from "@/components/settings/SettingsForm";
import { TestEmailButton } from "@/components/settings/TestEmailButton";
import { TwoFactorManage } from "@/components/settings/TwoFactorManage";
import { LocaleToggle } from "@/components/shell/LocaleToggle";
import { ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { TagPill } from "@/components/ui/TagPill";
import { getDb } from "@/db/client";
import { getPathname } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { auth } from "@/lib/auth/auth";
import { requirePageSession } from "@/lib/auth/session";
import { connectionStatus } from "@/lib/connections";
import { decimalToInput } from "@/lib/decimal";
import { LANGUAGES } from "@/lib/languages";
import { getSettings } from "@/lib/settings";
import { describeUserAgent } from "@/lib/user-agent";
import { ROUNDING_RULES } from "@/modules/crm/constants";

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "settings" });
  return { title: t("metaTitle") };
}

export default async function SettingsPage({ params }: LocaleParams) {
  const locale = await localeFrom(params);
  const session = await requirePageSession();
  const t = await getTranslations("settings");
  const te = await getTranslations("enums");
  const format = await getFormatter();

  const [sessions, settings] = await Promise.all([auth.api.listSessions({ headers: await headers() }), getSettings(getDb())]);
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

  const connections = connectionStatus(settings);
  const envModel = process.env.AI_MODEL?.trim() ?? "";

  const languageFields: SettingsField[] = [
    {
      key: "language.defaultInvoiceLanguage",
      kind: "select",
      label: t("language.defaultInvoiceLanguage"),
      hint: t("language.defaultInvoiceLanguageHint"),
      value: settings["language.defaultInvoiceLanguage"],
      options: LANGUAGES.map((l) => ({ value: l, label: te(`language.${l}`) })),
      wide: true,
    },
  ];

  const monthEndFields: SettingsField[] = [
    { key: "monthEnd.sendEmail", kind: "toggle", label: t("monthEnd.sendEmail"), hint: t("monthEnd.sendEmailHint"), value: settings["monthEnd.sendEmail"] },
    {
      key: "monthEnd.recipient",
      kind: "text",
      type: "email",
      label: t("monthEnd.recipient"),
      hint: t("monthEnd.recipientHint"),
      value: settings["monthEnd.recipient"],
      maxLength: 254,
    },
    {
      key: "monthEnd.sendDay",
      kind: "number",
      label: t("monthEnd.sendDay"),
      hint: t("monthEnd.sendDayHint"),
      value: String(settings["monthEnd.sendDay"]),
      min: 1,
      max: 28,
    },
    { key: "monthEnd.attachCsv", kind: "toggle", label: t("monthEnd.attachCsv"), value: settings["monthEnd.attachCsv"] },
    {
      key: "monthEnd.includeInvoiceTexts",
      kind: "toggle",
      label: t("monthEnd.includeInvoiceTexts"),
      hint: t("monthEnd.includeInvoiceTextsHint"),
      value: settings["monthEnd.includeInvoiceTexts"],
    },
  ];

  const invoicingFields: SettingsField[] = [
    {
      key: "invoicing.invoiceDate",
      kind: "select",
      label: t("invoicing.invoiceDate"),
      value: settings["invoicing.invoiceDate"],
      options: (["first_of_next_month", "last_of_month"] as const).map((v) => ({ value: v, label: t(`invoicing.invoiceDateOptions.${v}`) })),
    },
    {
      key: "invoicing.paymentTermDays",
      kind: "number",
      label: t("invoicing.paymentTermDays"),
      value: String(settings["invoicing.paymentTermDays"]),
      min: 0,
      max: 365,
    },
    {
      key: "invoicing.vatRatePercent",
      kind: "decimal",
      label: t("invoicing.vatRatePercent"),
      hint: t("invoicing.vatRatePercentHint"),
      value: decimalToInput(settings["invoicing.vatRatePercent"], locale).replace(/[.,]00$/, ""),
      placeholder: "19",
    },
    {
      key: "invoicing.roundingRule",
      kind: "select",
      label: t("invoicing.roundingRule"),
      hint: t("invoicing.roundingRuleHint"),
      value: settings["invoicing.roundingRule"],
      options: ROUNDING_RULES.map((r) => ({ value: r, label: te(`rounding.${r}`) })),
    },
    { key: "invoicing.unitLabelDe", kind: "text", label: t("invoicing.unitLabelDe"), value: settings["invoicing.unitLabelDe"], maxLength: 40 },
    { key: "invoicing.unitLabelEn", kind: "text", label: t("invoicing.unitLabelEn"), value: settings["invoicing.unitLabelEn"], maxLength: 40 },
  ];

  const aiFields: SettingsField[] = [
    { key: "ai.autoGenerate", kind: "toggle", label: t("ai.autoGenerate"), hint: t("ai.autoGenerateHint"), value: settings["ai.autoGenerate"] },
    {
      key: "ai.model",
      kind: "text",
      label: t("ai.model"),
      hint: envModel ? t("ai.modelHint", { model: envModel }) : t("ai.modelHintNone"),
      value: settings["ai.model"],
      placeholder: envModel || undefined,
      maxLength: 100,
      mono: true,
      wide: true,
    },
    {
      key: "ai.styleNotes",
      kind: "textarea",
      label: t("ai.styleNotes"),
      hint: t("ai.styleNotesHint"),
      value: settings["ai.styleNotes"],
      maxLength: 2000,
      rows: 3,
    },
  ];

  const timerFields: SettingsField[] = [
    {
      key: "timer.forgottenAfterHours",
      kind: "number",
      label: t("timer.forgottenAfterHours"),
      hint: t("timer.forgottenAfterHoursHint"),
      value: String(settings["timer.forgottenAfterHours"]),
      min: 1,
      max: 48,
    },
    {
      key: "timer.weekStartsOn",
      kind: "select",
      label: t("timer.weekStartsOn"),
      value: String(settings["timer.weekStartsOn"]),
      options: (["1", "0"] as const).map((v) => ({ value: v, label: t(`timer.weekStartsOnOptions.${v}`) })),
    },
  ];

  const status = (connected: boolean) => (
    <TagPill tone={connected ? "success" : "default"} className="shrink-0 whitespace-nowrap">
      {connected ? t("connections.connected") : t("connections.notConnected")}
    </TagPill>
  );

  return (
    <>
      <PageHeader label={t("label")} title={t("title")} />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("account.title")} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 px-5 py-4 text-sm">
            <dt className="text-text-tertiary">{t("account.name")}</dt>
            <dd>{session.user.name}</dd>
            <dt className="text-text-tertiary">{t("account.email")}</dt>
            <dd className="truncate">{session.user.email}</dd>
          </dl>
        </Card>

        <Card>
          <CardHeader title={t("language.title")} />
          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-[0.8125rem] font-medium text-text-secondary">{t("language.interface")}</span>
                <span className="text-xs text-text-tertiary">{t("language.interfaceHint")}</span>
              </div>
              <LocaleToggle remember />
            </div>
            <SettingsForm fields={languageFields} />
          </div>
        </Card>

        <Card>
          <CardHeader title={t("connections.title")} />
          <div className="flex flex-col gap-3 px-5 py-4">
            <p className="text-sm text-text-secondary">{t("connections.intro")}</p>
            <ul className="flex flex-col divide-y divide-border text-sm">
              <li className="flex items-start justify-between gap-3 py-2.5">
                <span className="flex flex-col gap-0.5">
                  <span>{t("connections.claude")}</span>
                  <span className="text-xs text-text-tertiary">
                    {!connections.claude.keySet
                      ? t("connections.claudeNoKey")
                      : connections.claude.model
                        ? t(`connections.claudeModel.${connections.claude.modelFrom ?? "settings"}`, { model: connections.claude.model })
                        : t("connections.claudeNoModel")}
                  </span>
                </span>
                {status(connections.claude.connected)}
              </li>
              <li className="flex items-start justify-between gap-3 py-2.5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span>{t("connections.email")}</span>
                  <span className="text-xs text-text-tertiary [overflow-wrap:anywhere]">
                    {connections.email.transport
                      ? t("connections.emailVia", { transport: t(`connections.transport.${connections.email.transport}`), from: connections.email.from ?? "" })
                      : t("connections.emailMissing")}
                  </span>
                </span>
                {status(connections.email.connected)}
              </li>
              <li className="flex items-start justify-between gap-3 py-2.5">
                <span className="flex flex-col gap-0.5">
                  <span>{t("connections.lexware")}</span>
                  <span className="text-xs text-text-tertiary">{t("connections.lexwareHint")}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {connections.lexware.connected ? <LexwareCheckButton /> : null}
                  {status(connections.lexware.connected)}
                </span>
              </li>
            </ul>
          </div>
        </Card>

        <Card>
          <CardHeader title={t("monthEnd.title")} />
          <div className="flex flex-col gap-4 px-5 py-4">
            <p className="text-sm text-text-secondary">{t("monthEnd.intro")}</p>
            <SettingsForm fields={monthEndFields} />
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <TestEmailButton language={locale} disabled={!connections.email.connected} />
              <p className="min-w-0 flex-1 text-xs text-text-tertiary">
                {connections.email.connected ? t("monthEnd.testHint") : t("monthEnd.testUnavailable")}
              </p>
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title={t("invoicing.title")} />
          <div className="flex flex-col gap-4 px-5 py-4">
            <p className="text-sm text-text-secondary">{t("invoicing.intro")}</p>
            <SettingsForm fields={invoicingFields} />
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
          <CardHeader title={t("ai.title")} />
          <div className="px-5 py-4">
            <SettingsForm fields={aiFields} />
          </div>
        </Card>

        <Card>
          <CardHeader title={t("timer.title")} />
          <div className="px-5 py-4">
            <SettingsForm fields={timerFields} />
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
    </>
  );
}
