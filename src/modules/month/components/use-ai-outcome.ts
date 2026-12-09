"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import type { AiOutcome } from "../service";

/** A toast message that says what happened with the AI descriptions, after the given lead. */
export function useAiOutcomeMessage() {
  const t = useTranslations("kit.ai");
  return useCallback(
    (ai: Pick<AiOutcome, "failed" | "skipped">, lead: string) => {
      if (ai.skipped === "not_configured") return `${lead} ${t("notConfigured")}`;
      if (ai.skipped === "disabled") return `${lead} ${t("disabled")}`;
      if (ai.failed > 0) return `${lead} ${t("failed", { count: ai.failed })}`;
      return lead;
    },
    [t],
  );
}
