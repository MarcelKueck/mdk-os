"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { authClient } from "@/lib/auth/client";
import { type AuthErrorKey, authErrorKey } from "./auth-errors";
import { FormError } from "./FormError";

type Step = "password" | "totp" | "backup";

/** Step one: email and password. Step two: the TOTP code (or a backup code). */
export function LoginForm({ next }: { next: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const [step, setStep] = useState<Step>("password");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [trustDevice, setTrustDevice] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step !== "password") codeRef.current?.focus();
  }, [step]);

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { data, error } = await authClient.signIn.email({
      email: String(form.get("email") ?? "").trim(),
      password: String(form.get("password") ?? ""),
    });
    if (error) {
      setPending(false);
      setError(authErrorKey(error));
      return;
    }
    if (data && typeof data === "object" && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setPending(false);
      setStep("totp");
      return;
    }
    // No second factor yet: the app sends the session to the two-factor setup.
    window.location.assign(next);
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    setPending(true);
    setError(null);
    const result =
      step === "totp"
        ? await authClient.twoFactor.verifyTotp({ code, trustDevice })
        : await authClient.twoFactor.verifyBackupCode({ code, trustDevice });
    if (result.error) {
      setPending(false);
      setError(authErrorKey(result.error));
      return;
    }
    window.location.assign(next);
  }

  if (step === "password") {
    return (
      <form onSubmit={submitPassword} className="flex flex-col gap-4" noValidate={false}>
        <Field label={t("email")} htmlFor="email">
          <input id="email" name="email" type="email" autoComplete="username" required className="field" />
        </Field>
        <Field label={t("password")} htmlFor="password">
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="field"
          />
        </Field>
        <FormError>{error ? t(`errors.${error}`) : null}</FormError>
        <Button type="submit" disabled={pending} className="mt-2 w-full">
          {pending ? tc("loading") : tc("continue")}
        </Button>
      </form>
    );
  }

  const isBackup = step === "backup";
  return (
    <form onSubmit={submitCode} className="flex flex-col gap-4">
      <div>
        <p className="font-semibold">{t("login.codeTitle")}</p>
        <p className="text-sm text-text-secondary">
          {isBackup ? t("login.backupIntro") : t("login.codeIntro")}
        </p>
      </div>
      <Field label={isBackup ? t("login.backupCode") : t("login.code")} htmlFor="code">
        <input
          ref={codeRef}
          key={step}
          id="code"
          name="code"
          required
          autoComplete="one-time-code"
          inputMode={isBackup ? "text" : "numeric"}
          pattern={isBackup ? undefined : "[0-9 ]{6,7}"}
          maxLength={isBackup ? 32 : 7}
          className="field num text-lg tracking-[0.3em]"
        />
      </Field>
      <label className="flex items-center gap-2.5 text-sm text-text-secondary">
        <input
          type="checkbox"
          checked={trustDevice}
          onChange={(e) => setTrustDevice(e.target.checked)}
          className="h-4 w-4 accent-text-primary"
        />
        {t("login.trustDevice")}
      </label>
      <FormError>{error ? t(`errors.${error}`) : null}</FormError>
      <Button type="submit" disabled={pending} className="mt-1 w-full">
        {pending ? tc("loading") : t("login.submit")}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          className="text-link text-text-secondary"
          onClick={() => {
            setError(null);
            setStep("password");
          }}
        >
          {tc("back")}
        </button>
        <button
          type="button"
          className="text-link text-text-secondary"
          onClick={() => {
            setError(null);
            setStep(isBackup ? "totp" : "backup");
          }}
        >
          {isBackup ? t("login.useAuthenticator") : t("login.useBackupCode")}
        </button>
      </div>
    </form>
  );
}
