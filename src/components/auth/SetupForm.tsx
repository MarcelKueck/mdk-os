"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { authClient } from "@/lib/auth/client";
import { type AuthErrorKey, authErrorKey } from "./auth-errors";
import { FormError } from "./FormError";

const MIN_PASSWORD = 12;

export function SetupForm({ tokenRequired, next }: { tokenRequired: boolean; next: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AuthErrorKey | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password.length < MIN_PASSWORD) return setError("PASSWORD_TOO_SHORT");
    if (password !== String(form.get("passwordRepeat") ?? "")) return setError("PASSWORDS_DIFFER");

    setPending(true);
    setError(null);
    const { error } = await authClient.signUp.email(
      {
        name: String(form.get("name") ?? "").trim(),
        email: String(form.get("email") ?? "").trim(),
        password,
      },
      { headers: { "x-setup-token": String(form.get("token") ?? "") } },
    );
    if (error) {
      setPending(false);
      setError(authErrorKey(error));
      return;
    }
    window.location.assign(next);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field label={t("setup.name")} htmlFor="name">
        <input id="name" name="name" autoComplete="name" required className="field" />
      </Field>
      <Field label={t("email")} htmlFor="email">
        <input id="email" name="email" type="email" autoComplete="email" required className="field" />
      </Field>
      <Field label={t("password")} htmlFor="password" hint={t("setup.passwordHint")}>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          required
          className="field"
        />
      </Field>
      <Field label={t("setup.passwordRepeat")} htmlFor="passwordRepeat">
        <input
          id="passwordRepeat"
          name="passwordRepeat"
          type="password"
          autoComplete="new-password"
          required
          className="field"
        />
      </Field>
      {tokenRequired ? (
        <Field label={t("setup.token")} htmlFor="token" hint={t("setup.tokenHint")}>
          <input id="token" name="token" type="password" autoComplete="off" required className="field" />
        </Field>
      ) : null}
      <FormError>{error ? t(`errors.${error}`) : null}</FormError>
      <Button type="submit" disabled={pending} className="mt-2 w-full">
        {pending ? tc("loading") : t("setup.submit")}
      </Button>
    </form>
  );
}
