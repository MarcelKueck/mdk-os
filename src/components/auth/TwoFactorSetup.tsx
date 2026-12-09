"use client";

import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { authClient } from "@/lib/auth/client";
import { type AuthErrorKey, authErrorKey } from "./auth-errors";
import { FormError } from "./FormError";
import { SignOutButton } from "./SignOutButton";

type Enrollment = { totpURI: string; backupCodes: string[] };

export function TwoFactorSetup({ done, loginPath }: { done: string; loginPath: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [copied, setCopied] = useState(false);

  // The TOTP URI holds the shared secret: the QR code is rendered here, never by a remote service.
  const qrSvg = useMemo(
    () =>
      enrollment
        ? renderSVG(enrollment.totpURI, { border: 2, whiteColor: "#ffffff", blackColor: "#0a0e1a" })
        : null,
    [enrollment],
  );
  const secret = useMemo(() => {
    if (!enrollment) return "";
    const raw = new URL(enrollment.totpURI).searchParams.get("secret") ?? "";
    return raw.replace(/(.{4})/g, "$1 ").trim();
  }, [enrollment]);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    setPending(true);
    setError(null);
    const { data, error } = await authClient.twoFactor.enable({ password });
    setPending(false);
    if (error || !data || !("totpURI" in data) || !data.totpURI) {
      setError(authErrorKey(error));
      return;
    }
    setEnrollment({ totpURI: data.totpURI, backupCodes: data.backupCodes ?? [] });
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    setPending(true);
    setError(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code });
    if (error) {
      setPending(false);
      setError(authErrorKey(error));
      return;
    }
    window.location.assign(done);
  }

  async function copyCodes() {
    if (!enrollment) return;
    await navigator.clipboard.writeText(enrollment.backupCodes.join("\n"));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  if (!enrollment) {
    return (
      <form onSubmit={start} className="flex flex-col gap-4">
        <Step index="01" title={t("twoFactor.stepPassword")} />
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
        <div className="flex items-center justify-between gap-3 pt-2">
          <SignOutButton loginPath={loginPath} />
          <Button type="submit" disabled={pending}>
            {pending ? tc("loading") : tc("continue")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 sm:grid-cols-[auto_1fr]">
        <div className="flex flex-col gap-3">
          <Step index="02" title={t("twoFactor.stepScan")} />
          <div
            className="h-44 w-44 overflow-hidden rounded-xl bg-white p-1 [&>svg]:h-full [&>svg]:w-full"
            data-testid="totp-qr"
            dangerouslySetInnerHTML={{ __html: qrSvg ?? "" }}
          />
          <p className="max-w-44 text-xs text-text-tertiary">{t("twoFactor.manualKey")}</p>
          <code data-testid="totp-secret" className="num max-w-44 break-all text-xs text-text-secondary">
            {secret}
          </code>
        </div>
        <div className="flex flex-col gap-3">
          <Step index="03" title={t("twoFactor.stepBackup")} />
          <p className="text-sm text-text-secondary">{t("twoFactor.backupHint")}</p>
          <ul className="num grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-border bg-bg-primary p-3 text-sm">
            {enrollment.backupCodes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
          <Button variant="secondary" size="sm" onClick={copyCodes} className="self-start">
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? tc("copied") : t("twoFactor.copyCodes")}
          </Button>
        </div>
      </div>
      <form onSubmit={verify} className="flex flex-col gap-3 border-t border-border pt-5">
        <Step index="04" title={t("twoFactor.stepVerify")} />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label={t("login.code")} htmlFor="code" className="sm:w-48">
            <input
              id="code"
              name="code"
              required
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              className="field num text-lg tracking-[0.3em]"
            />
          </Field>
          <Button type="submit" disabled={pending}>
            {pending ? tc("loading") : t("twoFactor.verify")}
          </Button>
        </div>
        <FormError>{error ? t(`errors.${error}`) : null}</FormError>
      </form>
    </div>
  );
}

function Step({ index, title }: { index: string; title: string }) {
  return (
    <p className="flex items-center gap-2.5 font-semibold">
      <span className="mono-label text-accent">{index}</span>
      <span>{title}</span>
    </p>
  );
}
