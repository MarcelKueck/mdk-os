"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useErrorMessage } from "@/components/ui/use-action";
import { checkLexwareAction } from "@/lib/settings/actions";

/** Checks the Lexware key with one read, and names the company it belongs to. */
export function LexwareCheckButton() {
  const t = useTranslations("settings.connections");
  const toast = useToast();
  const errorMessage = useErrorMessage();
  const [pending, startTransition] = useTransition();

  function check() {
    startTransition(async () => {
      const result = await checkLexwareAction().catch(() => null);
      if (result?.ok) {
        toast.show({ message: result.data.companyName ? t("lexwareOk", { company: result.data.companyName }) : t("lexwareOkNoName") });
        return;
      }
      const error = result?.error ?? { code: "UNKNOWN" as const };
      if (error.code === "LEXWARE_FAILED" && error.details?.reason === "unauthorized") {
        toast.show({ message: t("lexwareUnauthorized"), tone: "error" });
        return;
      }
      const detail = typeof error.details?.message === "string" ? error.details.message : null;
      toast.show({ message: detail ? `${errorMessage(error)} (${detail})` : errorMessage(error), tone: "error" });
    });
  }

  return (
    <Button variant="ghost" size="sm" onClick={check} disabled={pending}>
      {pending ? t("checking") : t("check")}
    </Button>
  );
}
