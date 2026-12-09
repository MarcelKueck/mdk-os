"use client";

import { useTranslations } from "next-intl";
import { type FormEvent } from "react";
import { FormError } from "@/components/auth/FormError";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { formValues, useActionForm } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { saveSettingsAction } from "@/lib/settings/actions";

/** One setting in a form. Labels, hints and options arrive translated from the page. */
export type SettingsField = {
  key: string;
  label: string;
  hint?: string;
  /** Spans both columns of the form. */
  wide?: boolean;
} & (
  | { kind: "toggle"; value: boolean }
  | { kind: "number"; value: string; min: number; max: number }
  | { kind: "decimal"; value: string; placeholder?: string }
  | { kind: "text"; value: string; maxLength: number; type?: "text" | "email"; placeholder?: string; mono?: boolean }
  | { kind: "textarea"; value: string; maxLength: number; rows: number; placeholder?: string }
  | { kind: "select"; value: string; options: { value: string; label: string }[] }
);

const inputId = (key: string) => `setting-${key.replace(".", "-")}`;

/** A card's settings with one save button. Every change is checked on the server and logged. */
export function SettingsForm({ fields }: { fields: SettingsField[] }) {
  const t = useTranslations("settings.form");
  const toast = useToast();
  const { submit, pending, fieldError, generalError } = useActionForm();
  const keys = fields.map((f) => f.key);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    submit(
      () => saveSettingsAction(keys, values),
      (changed) => toast.show({ message: changed.length > 0 ? t("saved") : t("unchanged") }),
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        {fields.map((field) => {
          const id = inputId(field.key);
          const error = fieldError(field.key);
          const span = field.wide || field.kind === "toggle" || field.kind === "textarea" ? "sm:col-span-2" : "";
          if (field.kind === "toggle") {
            return (
              <label key={field.key} htmlFor={id} className={`flex items-start gap-2.5 text-sm ${span}`}>
                <input id={id} name={field.key} type="checkbox" defaultChecked={field.value} className="mt-0.5 h-4 w-4 shrink-0 accent-text-primary" />
                <span className="flex flex-col gap-0.5">
                  <span>{field.label}</span>
                  {field.hint ? <span className="text-xs text-text-tertiary">{field.hint}</span> : null}
                </span>
              </label>
            );
          }
          const common = { id, name: field.key, "aria-invalid": error ? true : undefined } as const;
          return (
            <Field key={field.key} label={field.label} htmlFor={id} hint={field.hint} error={error} className={span}>
              {field.kind === "select" ? (
                <select {...common} defaultValue={field.value} className="field">
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : field.kind === "textarea" ? (
                <textarea
                  {...common}
                  defaultValue={field.value}
                  rows={field.rows}
                  maxLength={field.maxLength}
                  placeholder={field.placeholder}
                  className="field resize-y"
                />
              ) : field.kind === "number" ? (
                <input
                  {...common}
                  type="number"
                  inputMode="numeric"
                  min={field.min}
                  max={field.max}
                  defaultValue={field.value}
                  className="field num"
                />
              ) : field.kind === "decimal" ? (
                <input {...common} inputMode="decimal" defaultValue={field.value} placeholder={field.placeholder} className="field num" />
              ) : (
                <input
                  {...common}
                  type={field.type ?? "text"}
                  maxLength={field.maxLength}
                  defaultValue={field.value}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  spellCheck={field.type === "email" ? false : undefined}
                  className={`field ${field.mono ? "font-mono text-[0.8125rem]" : ""}`}
                />
              )}
            </Field>
          );
        })}
      </div>
      <FormError>{generalError(keys)}</FormError>
      <Button type="submit" variant="secondary" size="sm" disabled={pending} className="self-start">
        {pending ? t("saving") : t("save")}
      </Button>
    </form>
  );
}
