"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useCallback } from "react";
import { FormError } from "@/components/auth/FormError";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { formValues, useActionForm } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { useRouter } from "@/i18n/navigation";
import { decimalToInput } from "@/lib/decimal";
import { LANGUAGES, type Language } from "@/lib/languages";
import { createClientAction, updateClientAction } from "../actions";
import { COLOR_PRESETS } from "../colors";
import { ROUNDING_RULES, TAX_CASES, type RoundingRule } from "../constants";
import type { Client } from "../schema";
import type { ClientInput } from "../service";
import { ColorField } from "./ColorField";

/** Defaults from the settings, shown for empty invoicing fields. */
export type InvoicingDefaults = {
  paymentTermDays: number;
  roundingRule: RoundingRule;
  invoiceLanguage: Language;
};

const FIELDS = [
  "name",
  "legalForm",
  "address",
  "vatId",
  "customerNumber",
  "invoiceLanguage",
  "taxCase",
  "defaultHourlyRate",
  "paymentTermDays",
  "roundingRule",
  "color",
  "notes",
] as const;

/** Create or edit a client. Without `client` it creates one and opens its page. */
export function ClientFormDialog({
  open,
  onClose,
  client,
  defaults,
  nextColor = COLOR_PRESETS[0],
}: {
  open: boolean;
  onClose: () => void;
  client?: Client;
  defaults: InvoicingDefaults;
  /** Colour preselected for a new client. */
  nextColor?: string;
}) {
  const t = useTranslations("clients");
  const te = useTranslations("enums");
  const tc = useTranslations("common");
  const locale = useLocale() as Language;
  const router = useRouter();
  const toast = useToast();
  const conflict = useCallback((field: string) => (field === "name" || field === "customerNumber" ? t(`conflict.${field}`) : undefined), [t]);
  const { submit, pending, fieldError, generalError } = useActionForm({ conflict });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The service validates and normalises every field.
    const input = formValues(event.currentTarget) as unknown as ClientInput;
    if (client) {
      submit(
        () => updateClientAction(client.id, input),
        () => {
          toast.show({ message: tc("saved") });
          onClose();
        },
      );
    } else {
      submit(
        () => createClientAction(input),
        (id) => {
          toast.show({ message: t("toast.created") });
          onClose();
          router.push({ pathname: "/clients/[id]", params: { id } });
        },
      );
    }
  }

  const text = (key: (typeof FIELDS)[number]) => ({
    id: `client-${key}`,
    name: key,
    "aria-invalid": fieldError(key) ? true : undefined,
  });

  return (
    <Dialog open={open} onClose={onClose} title={client ? t("form.titleEdit") : t("form.titleNew")} size="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <section className="flex flex-col gap-3">
          <h3 className="mono-label text-text-tertiary">{t("form.sectionMaster")}</h3>
          <Field label={t("fields.name")} htmlFor="client-name" hint={t("fields.nameHint")} error={fieldError("name")}>
            <input {...text("name")} required maxLength={200} defaultValue={client?.name} className="field" autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("fields.legalForm")} htmlFor="client-legalForm" error={fieldError("legalForm")}>
              <input {...text("legalForm")} maxLength={60} defaultValue={client?.legalForm ?? ""} placeholder="GmbH" className="field" />
            </Field>
            <Field label={t("fields.customerNumber")} htmlFor="client-customerNumber" error={fieldError("customerNumber")}>
              <input {...text("customerNumber")} maxLength={40} defaultValue={client?.customerNumber ?? ""} className="field num" />
            </Field>
            <Field label={t("fields.address")} htmlFor="client-address" error={fieldError("address")}>
              <textarea {...text("address")} rows={3} maxLength={1000} defaultValue={client?.address ?? ""} className="field resize-y" />
            </Field>
            <Field label={t("fields.vatId")} htmlFor="client-vatId" error={fieldError("vatId")}>
              <input {...text("vatId")} maxLength={40} defaultValue={client?.vatId ?? ""} placeholder="DE123456789" className="field num" />
            </Field>
          </div>
          <ColorField name="color" defaultValue={client?.color ?? nextColor} />
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="mono-label text-text-tertiary">{t("form.sectionInvoicing")}</h3>
          <p className="-mt-1 text-xs text-text-tertiary">{t("form.invoicingHint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("fields.invoiceLanguage")} htmlFor="client-invoiceLanguage" error={fieldError("invoiceLanguage")}>
              <select {...text("invoiceLanguage")} defaultValue={client?.invoiceLanguage ?? defaults.invoiceLanguage} className="field">
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {te(`language.${l}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("fields.taxCase")} htmlFor="client-taxCase" error={fieldError("taxCase")}>
              <select {...text("taxCase")} defaultValue={client?.taxCase ?? "domestic"} className="field">
                {TAX_CASES.map((c) => (
                  <option key={c} value={c}>
                    {te(`taxCase.${c}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("fields.defaultHourlyRate")} htmlFor="client-defaultHourlyRate" hint={t("form.rateHint")} error={fieldError("defaultHourlyRate")}>
              <input
                {...text("defaultHourlyRate")}
                inputMode="decimal"
                defaultValue={decimalToInput(client?.defaultHourlyRate, locale)}
                placeholder={locale === "de" ? "80,00" : "80.00"}
                className="field num"
              />
            </Field>
            <Field label={t("fields.paymentTermDays")} htmlFor="client-paymentTermDays" error={fieldError("paymentTermDays")}>
              <input
                {...text("paymentTermDays")}
                type="number"
                min={0}
                max={365}
                inputMode="numeric"
                defaultValue={client?.paymentTermDays ?? ""}
                placeholder={t("form.defaultValue", { value: String(defaults.paymentTermDays) })}
                className="field num"
              />
            </Field>
            <Field label={t("fields.roundingRule")} htmlFor="client-roundingRule" error={fieldError("roundingRule")} className="sm:col-span-2">
              <select {...text("roundingRule")} defaultValue={client?.roundingRule ?? ""} className="field">
                <option value="">{t("form.defaultValue", { value: te(`rounding.${defaults.roundingRule}`) })}</option>
                {ROUNDING_RULES.map((r) => (
                  <option key={r} value={r}>
                    {te(`rounding.${r}`)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </section>

        <Field label={t("fields.notes")} htmlFor="client-notes" error={fieldError("notes")}>
          <textarea {...text("notes")} rows={3} maxLength={10_000} defaultValue={client?.notes ?? ""} className="field resize-y" />
        </Field>

        <FormError>{generalError(FIELDS)}</FormError>
        <DialogActions>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? tc("loading") : client ? tc("save") : t("form.create")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
