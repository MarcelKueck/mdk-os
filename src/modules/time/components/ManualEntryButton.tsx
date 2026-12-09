"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { useTimer } from "./TimerProvider";

/** Opens the manual entry dialog, like the N shortcut. */
export function ManualEntryButton() {
  const t = useTranslations("timer");
  const timer = useTimer();
  return (
    <Button variant="secondary" size="sm" onClick={timer.openManualEntry} aria-keyshortcuts="N">
      <Plus size={15} aria-hidden="true" />
      {t("manualEntry")}
    </Button>
  );
}
