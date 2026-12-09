"use client";

import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";

export function SignOutButton({
  loginPath,
  className = "",
  iconOnly = false,
}: {
  loginPath: string;
  className?: string;
  iconOnly?: boolean;
}) {
  const t = useTranslations("nav");
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    await authClient.signOut();
    window.location.assign(loginPath);
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={pending}
      aria-label={iconOnly ? t("signOut") : undefined}
      className={`inline-flex items-center gap-2 text-sm text-text-secondary transition-colors hover:text-text-primary disabled:opacity-50 ${className}`}
    >
      <LogOut size={16} aria-hidden="true" />
      {iconOnly ? null : t("signOut")}
    </button>
  );
}
