"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useCallback, useState } from "react";
import { FormError } from "@/components/auth/FormError";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { formValues, useActionForm } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { useRouter } from "@/i18n/navigation";
import { decimalToInput, formatMoney } from "@/lib/decimal";
import type { Language } from "@/lib/languages";
import { createProjectAction, updateProjectAction } from "../actions";
import { PROJECT_STATUSES } from "../constants";
import type { Client, Project } from "../schema";
import type { ProjectInput } from "../service";
import { ColorField } from "./ColorField";

export type ClientChoice = Pick<Client, "id" | "name" | "color" | "defaultHourlyRate" | "archived">;

const FIELDS = [
  "clientId",
  "name",
  "status",
  "hourlyRate",
  "color",
  "billableDefault",
  "budgetHours",
  "invoiceTitleDe",
  "invoiceTitleEn",
  "scopeNoteDe",
  "scopeNoteEn",
  "closingNoteDe",
  "closingNoteEn",
] as const;

/**
 * Create or edit a project, including its invoice texts in German and
 * English. Empty rate and colour fall back to the client's.
 */
export function ProjectFormDialog({
  open,
  onClose,
  project,
  clients,
  clientId: fixedClientId,
  openAfterCreate = false,
}: {
  open: boolean;
  onClose: () => void;
  project?: Project;
  clients: ClientChoice[];
  /** Preselects the client, e.g. on the client page. */
  clientId?: string;
  /** Opens the new project's page after creating it. */
  openAfterCreate?: boolean;
}) {
  const t = useTranslations("projects");
  const te = useTranslations("enums");
  const tc = useTranslations("common");
  const locale = useLocale() as Language;
  const router = useRouter();
  const toast = useToast();
  const initialClient = project?.clientId ?? fixedClientId ?? clients.find((c) => !c.archived)?.id ?? "";
  const [clientId, setClientId] = useState(initialClient);
  const client = clients.find((c) => c.id === clientId);
  const conflict = useCallback((field: string) => (field === "name" ? t("conflict.name") : undefined), [t]);
  const { submit, pending, fieldError, generalError } = useActionForm({ conflict });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = formValues(event.currentTarget) as unknown as ProjectInput;
    if (project) {
      submit(
        () => updateProjectAction(project.id, input),
        () => {
          toast.show({ message: tc("saved") });
          onClose();
        },
      );
    } else {
      submit(
        () => createProjectAction(input),
        (id) => {
          toast.show({ message: t("toast.created") });
          onClose();
          if (openAfterCreate) router.push({ pathname: "/projects/[id]", params: { id } });
        },
      );
    }
  }

  const attrs = (key: (typeof FIELDS)[number]) => ({
    id: `project-${key}`,
    name: key,
    "aria-invalid": fieldError(key) ? true : undefined,
  });

  const clientRate = client?.defaultHourlyRate ? formatMoney(client.defaultHourlyRate, locale) : null;
  const selectable = clients.filter((c) => !c.archived || c.id === initialClient);

  return (
    <Dialog open={open} onClose={onClose} title={project ? t("form.titleEdit") : t("form.titleNew")} size="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <section className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("fields.client")} htmlFor="project-clientId" error={fieldError("clientId")}>
              <select
                {...attrs("clientId")}
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                disabled={Boolean(project)}
                className="field"
              >
                {selectable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {/* A disabled select sends nothing; the client of a project does not change. */}
              {project ? <input type="hidden" name="clientId" value={clientId} /> : null}
            </Field>
            <Field label={t("fields.name")} htmlFor="project-name" error={fieldError("name")}>
              <input {...attrs("name")} required maxLength={200} defaultValue={project?.name} autoFocus className="field" />
            </Field>
            <Field label={t("fields.status")} htmlFor="project-status" error={fieldError("status")}>
              <select {...attrs("status")} defaultValue={project?.status ?? "active"} className="field">
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {te(`projectStatus.${s}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={t("fields.hourlyRate")}
              htmlFor="project-hourlyRate"
              hint={clientRate ? t("form.rateFromClient", { rate: clientRate }) : t("form.rateNone")}
              error={fieldError("hourlyRate")}
            >
              <input
                {...attrs("hourlyRate")}
                inputMode="decimal"
                defaultValue={decimalToInput(project?.hourlyRate, locale)}
                placeholder={clientRate ?? ""}
                className="field num"
              />
            </Field>
            <Field label={t("fields.budgetHours")} htmlFor="project-budgetHours" hint={t("form.budgetHint")} error={fieldError("budgetHours")}>
              <input
                {...attrs("budgetHours")}
                inputMode="decimal"
                defaultValue={decimalToInput(project?.budgetHours, locale)}
                className="field num"
              />
            </Field>
            <div className="flex items-end pb-2">
              <label className="flex items-start gap-2.5 text-sm">
                <input
                  {...attrs("billableDefault")}
                  type="checkbox"
                  defaultChecked={project?.billableDefault ?? true}
                  className="mt-0.5 h-4 w-4 accent-text-primary"
                />
                <span className="flex flex-col gap-0.5">
                  <span>{t("fields.billableDefault")}</span>
                  <span className="text-xs text-text-tertiary">{t("form.billableHint")}</span>
                </span>
              </label>
            </div>
          </div>
          <ColorField key={clientId} name="color" defaultValue={project?.color ?? null} inheritColor={client?.color ?? "#7d8597"} />
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="mono-label text-text-tertiary">{t("form.sectionTexts")}</h3>
          <p className="-mt-1 text-xs text-text-tertiary">{t("form.textsHint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("fields.invoiceTitleDe")} htmlFor="project-invoiceTitleDe" error={fieldError("invoiceTitleDe")}>
              <input {...attrs("invoiceTitleDe")} lang="de" maxLength={300} defaultValue={project?.invoiceTitleDe ?? ""} className="field" />
            </Field>
            <Field label={t("fields.invoiceTitleEn")} htmlFor="project-invoiceTitleEn" error={fieldError("invoiceTitleEn")}>
              <input {...attrs("invoiceTitleEn")} lang="en" maxLength={300} defaultValue={project?.invoiceTitleEn ?? ""} className="field" />
            </Field>
            <Field label={t("fields.scopeNoteDe")} htmlFor="project-scopeNoteDe" error={fieldError("scopeNoteDe")}>
              <textarea {...attrs("scopeNoteDe")} lang="de" rows={3} maxLength={2000} defaultValue={project?.scopeNoteDe ?? ""} className="field resize-y" />
            </Field>
            <Field label={t("fields.scopeNoteEn")} htmlFor="project-scopeNoteEn" error={fieldError("scopeNoteEn")}>
              <textarea {...attrs("scopeNoteEn")} lang="en" rows={3} maxLength={2000} defaultValue={project?.scopeNoteEn ?? ""} className="field resize-y" />
            </Field>
            <Field label={t("fields.closingNoteDe")} htmlFor="project-closingNoteDe" error={fieldError("closingNoteDe")}>
              <textarea {...attrs("closingNoteDe")} lang="de" rows={2} maxLength={2000} defaultValue={project?.closingNoteDe ?? ""} className="field resize-y" />
            </Field>
            <Field label={t("fields.closingNoteEn")} htmlFor="project-closingNoteEn" error={fieldError("closingNoteEn")}>
              <textarea {...attrs("closingNoteEn")} lang="en" rows={2} maxLength={2000} defaultValue={project?.closingNoteEn ?? ""} className="field resize-y" />
            </Field>
          </div>
        </section>

        <FormError>{generalError(FIELDS)}</FormError>
        <DialogActions>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" size="sm" disabled={pending || !clientId}>
            {pending ? tc("loading") : project ? tc("save") : t("form.create")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
