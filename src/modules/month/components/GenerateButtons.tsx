"use client";

import { FilePlus2, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useRunAction } from "@/components/ui/use-action";
import { generateKitAction, generateMissingKitsAction } from "../actions";
import { useAiOutcomeMessage } from "./use-ai-outcome";

/** The month's primary action: one kit for every client with billable hours that has none yet. */
export function GenerateAllButton({ period, count }: { period: string; count: number }) {
  const t = useTranslations("month");
  const run = useRunAction();
  const toast = useToast();
  const aiMessage = useAiOutcomeMessage();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="accent"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await run(generateMissingKitsAction(period));
          if (!result) return;
          const { generated, aiFailed, aiSkipped, missingRate } = result.data;
          let message = aiMessage({ failed: aiFailed, skipped: aiSkipped ?? undefined }, t("generated", { count: generated }));
          if (missingRate.length > 0) message += ` ${t("skippedMissingRate", { clients: missingRate.join(", ") })}`;
          toast.show({ message, duration: 8000 });
        })
      }
    >
      <Sparkles size={14} aria-hidden="true" className={pending ? "animate-pulse" : ""} />
      {pending ? t("generating") : t("generateAll", { count })}
    </Button>
  );
}

/** Creates one client's kit. */
export function CreateKitButton({ clientId, period, disabled }: { clientId: string; period: string; disabled?: boolean }) {
  const t = useTranslations("month");
  const tk = useTranslations("kit");
  const run = useRunAction();
  const toast = useToast();
  const aiMessage = useAiOutcomeMessage();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={pending || disabled}
      onClick={() =>
        startTransition(async () => {
          const result = await run(generateKitAction(clientId, period));
          if (result) toast.show({ message: aiMessage(result.data, tk("created")) });
        })
      }
    >
      <FilePlus2 size={14} aria-hidden="true" />
      {pending ? t("generating") : t("createKit")}
    </Button>
  );
}
