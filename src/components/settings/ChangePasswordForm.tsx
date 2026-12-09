"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { type AuthErrorKey, authErrorKey } from "@/components/auth/auth-errors";
import { FormError } from "@/components/auth/FormError";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { authClient } from "@/lib/auth/client";

export function ChangePasswordForm() {
  const t = useTranslations("settings.password");
  const ta = useTranslations("auth");
  const tc = useTranslations("common");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const newPassword = String(form.get("newPassword") ?? "");
    setDone(false);
    if (newPassword.length < 12) return setError("PASSWORD_TOO_SHORT");
    if (newPassword !== String(form.get("repeat") ?? "")) return setError("PASSWORDS_DIFFER");
    setPending(true);
    setError(null);
    const { error } = await authClient.changePassword({
      currentPassword: String(form.get("currentPassword") ?? ""),
      newPassword,
      revokeOtherSessions: true,
    });
    setPending(false);
    if (error) return setError(authErrorKey(error));
    formEl.reset();
    setDone(true);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Field label={t("current")} htmlFor="currentPassword">
        <input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required className="field" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("new")} htmlFor="newPassword" hint={ta("setup.passwordHint")}>
          <input id="newPassword" name="newPassword" type="password" autoComplete="new-password" minLength={12} required className="field" />
        </Field>
        <Field label={t("repeat")} htmlFor="repeat">
          <input id="repeat" name="repeat" type="password" autoComplete="new-password" required className="field" />
        </Field>
      </div>
      <FormError>{error ? ta(`errors.${error}`) : null}</FormError>
      {done ? <p role="status" className="text-sm text-success">{t("done")}</p> : null}
      <Button type="submit" variant="secondary" size="sm" disabled={pending} className="self-start">
        {pending ? tc("loading") : t("submit")}
      </Button>
    </form>
  );
}
