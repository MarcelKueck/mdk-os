"use client";

import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { type AuthErrorKey, authErrorKey } from "@/components/auth/auth-errors";
import { FormError } from "@/components/auth/FormError";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { TagPill } from "@/components/ui/TagPill";
import { authClient } from "@/lib/auth/client";

/** New backup codes, or switching to another authenticator (disable, then set up again). */
export function TwoFactorManage({ setupPath }: { setupPath: string }) {
  const t = useTranslations("settings.twoFactor");
  const ta = useTranslations("auth");
  const tc = useTranslations("common");
  const [pending, setPending] = useState<"codes" | "reset" | null>(null);
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.value === "reset" ? "reset" : "codes";
    const password = String(new FormData(event.currentTarget).get("twoFactorPassword") ?? "");
    setPending(intent);
    setError(null);
    if (intent === "codes") {
      const { data, error } = await authClient.twoFactor.generateBackupCodes({ password });
      setPending(null);
      if (error || !data) return setError(authErrorKey(error));
      setCodes(data.backupCodes);
      return;
    }
    const { error } = await authClient.twoFactor.disable({ password });
    if (error) {
      setPending(null);
      return setError(authErrorKey(error));
    }
    window.location.assign(setupPath);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <ShieldCheck size={18} aria-hidden="true" className="mt-0.5 text-success" />
        <div className="flex flex-col gap-1">
          <TagPill tone="success" className="self-start">{t("active")}</TagPill>
          <p className="text-sm text-text-secondary">{t("description")}</p>
        </div>
      </div>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Field label={t("password")} htmlFor="twoFactorPassword">
          <input id="twoFactorPassword" name="twoFactorPassword" type="password" autoComplete="current-password" required className="field sm:max-w-xs" />
        </Field>
        <FormError>{error ? ta(`errors.${error}`) : null}</FormError>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" value="codes" variant="secondary" size="sm" disabled={pending !== null}>
            {pending === "codes" ? tc("loading") : t("regenerate")}
          </Button>
          <Button type="submit" value="reset" variant="ghost" size="sm" disabled={pending !== null}>
            {pending === "reset" ? tc("loading") : t("reset")}
          </Button>
        </div>
        <dl className="grid gap-1 text-xs text-text-tertiary sm:grid-cols-[auto_1fr] sm:gap-x-3">
          <dt className="font-medium text-text-secondary">{t("regenerate")}</dt>
          <dd>{t("regenerateHint")}</dd>
          <dt className="font-medium text-text-secondary">{t("reset")}</dt>
          <dd>{t("resetHint")}</dd>
        </dl>
      </form>
      {codes ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-bg-primary p-4">
          <p className="text-sm text-text-secondary">{t("newCodes")}</p>
          <ul className="num grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-5">
            {codes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
