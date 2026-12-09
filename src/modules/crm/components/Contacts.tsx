"use client";

import { Mail, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";
import { FormError } from "@/components/auth/FormError";
import { Button, IconButton } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { formValues, useActionForm } from "@/components/ui/form";
import { TagPill } from "@/components/ui/TagPill";
import { useToast } from "@/components/ui/Toast";
import { useRunAction } from "@/components/ui/use-action";
import { createContactAction, deleteContactAction, updateContactAction } from "../actions";
import { SALUTATIONS } from "../constants";
import type { Contact } from "../schema";
import type { ContactInput } from "../service";

const FIELDS = ["name", "salutation", "email", "phone", "isBillingContact"] as const;

/** The client page's contact list with add, edit and delete. */
export function Contacts({ clientId, contacts }: { clientId: string; contacts: Contact[] }) {
  const t = useTranslations("contacts");
  const te = useTranslations("enums");
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [deleting, setDeleting] = useState<Contact | null>(null);
  const [pending, startTransition] = useTransition();
  const run = useRunAction();

  function confirmDelete() {
    const contact = deleting;
    if (!contact) return;
    startTransition(async () => {
      await run(deleteContactAction(contact.id), { success: t("deleted") });
      setDeleting(null);
    });
  }

  return (
    <div className="flex flex-col">
      {contacts.length === 0 ? (
        <p className="px-5 py-4 text-sm text-text-tertiary">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {contacts.map((contact) => (
            <li key={contact.id} className="flex items-start gap-3 px-5 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {contact.salutation !== "none" ? <span className="text-text-secondary">{te(`salutation.${contact.salutation}`)}</span> : null}
                  <span>{contact.name}</span>
                  {contact.isBillingContact ? <TagPill tone="info">{t("billing")}</TagPill> : null}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-text-secondary">
                  {contact.email ? (
                    <a href={`mailto:${contact.email}`} className="text-link inline-flex items-center gap-1.5">
                      <Mail size={13} aria-hidden="true" />
                      {contact.email}
                    </a>
                  ) : null}
                  {contact.phone ? (
                    <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="text-link inline-flex items-center gap-1.5">
                      <Phone size={13} aria-hidden="true" />
                      {contact.phone}
                    </a>
                  ) : null}
                </div>
              </div>
              <IconButton aria-label={t("edit", { name: contact.name })} onClick={() => setEditing(contact)}>
                <Pencil size={15} aria-hidden="true" />
              </IconButton>
              <IconButton aria-label={t("delete", { name: contact.name })} onClick={() => setDeleting(contact)}>
                <Trash2 size={15} aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-border px-4 py-2.5">
        <Button variant="ghost" size="sm" onClick={() => setEditing("new")}>
          <Plus size={15} aria-hidden="true" />
          {t("add")}
        </Button>
      </div>

      {editing ? (
        <ContactFormDialog
          clientId={clientId}
          contact={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        pending={pending}
        title={t("deleteTitle")}
        confirmLabel={t("deleteConfirm")}
      >
        {t("deleteBody", { name: deleting?.name ?? "" })}
      </ConfirmDialog>
    </div>
  );
}

function ContactFormDialog({ clientId, contact, onClose }: { clientId: string; contact?: Contact; onClose: () => void }) {
  const t = useTranslations("contacts");
  const te = useTranslations("enums");
  const tc = useTranslations("common");
  const toast = useToast();
  const { submit, pending, fieldError, generalError } = useActionForm();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = formValues(event.currentTarget) as unknown as ContactInput;
    submit(
      () => (contact ? updateContactAction(contact.id, input) : createContactAction(clientId, input)),
      () => {
        toast.show({ message: contact ? tc("saved") : t("created") });
        onClose();
      },
    );
  }

  const attrs = (key: (typeof FIELDS)[number]) => ({
    id: `contact-${key}`,
    name: key,
    "aria-invalid": fieldError(key) ? true : undefined,
  });

  return (
    <Dialog open onClose={onClose} title={contact ? t("titleEdit") : t("titleNew")}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <Field label={t("fields.salutation")} htmlFor="contact-salutation" error={fieldError("salutation")}>
            <select {...attrs("salutation")} defaultValue={contact?.salutation ?? "none"} className="field">
              {SALUTATIONS.map((s) => (
                <option key={s} value={s}>
                  {te(`salutation.${s}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("fields.name")} htmlFor="contact-name" error={fieldError("name")}>
            <input {...attrs("name")} required maxLength={200} defaultValue={contact?.name} autoFocus className="field" />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("fields.email")} htmlFor="contact-email" error={fieldError("email")}>
            <input {...attrs("email")} type="email" maxLength={320} defaultValue={contact?.email ?? ""} className="field" />
          </Field>
          <Field label={t("fields.phone")} htmlFor="contact-phone" error={fieldError("phone")}>
            <input {...attrs("phone")} type="tel" maxLength={60} defaultValue={contact?.phone ?? ""} className="field" />
          </Field>
        </div>
        <label className="flex items-start gap-2.5 text-sm">
          <input
            {...attrs("isBillingContact")}
            type="checkbox"
            defaultChecked={contact?.isBillingContact ?? false}
            className="mt-0.5 h-4 w-4 accent-text-primary"
          />
          <span className="flex flex-col gap-0.5">
            <span>{t("fields.isBillingContact")}</span>
            <span className="text-xs text-text-tertiary">{t("fields.isBillingContactHint")}</span>
          </span>
        </label>
        <FormError>{generalError(FIELDS)}</FormError>
        <DialogActions>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? tc("loading") : tc("save")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
