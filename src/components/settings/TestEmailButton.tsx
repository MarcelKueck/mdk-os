"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useErrorMessage } from "@/components/ui/use-action";
import type { Language } from "@/lib/languages";
import { monthLabel } from "@/modules/month/format";
import { sendTestSummaryAction } from "@/modules/month/actions";

/** Sends last month's summary as a test, so the email setup can be checked without waiting for the 1st. */
export function TestEmailButton({ language, disabled = false }: { language: Language; disabled?: boolean }) {
  const t = useTranslations("settings.monthEnd");
  const toast = useToast();
  const errorMessage = useErrorMessage();
  const [pending, startTransition] = useTransition();

  function send() {
    startTransition(async () => {
      const result = await sendTestSummaryAction().catch(() => null);
      if (result?.ok) {
        toast.show({ message: t("testSent", { month: monthLabel(result.data.period, language), recipient: result.data.recipient }) });
        return;
      }
      const error = result?.error ?? { code: "UNKNOWN" as const };
      const detail = typeof error.details?.message === "string" ? error.details.message : null;
      toast.show({ message: detail ? `${errorMessage(error)} (${detail})` : errorMessage(error), tone: "error" });
    });
  }

  return (
    <Button variant="secondary" size="sm" onClick={send} disabled={pending || disabled}>
      {pending ? t("testSending") : t("test")}
    </Button>
  );
}
