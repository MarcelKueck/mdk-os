"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { isFieldError, type ActionError, type ActionResult } from "@/lib/action-result";
import { useToast } from "./Toast";

/** The translated message for an action error: the field reason if there is one, else the error code. */
export function useErrorMessage(): (error: ActionError) => string {
  const t = useTranslations();
  return useCallback(
    (error: ActionError) => {
      const reason = error.details?.reason;
      if (error.code === "VALIDATION" && isFieldError(reason)) return t(`fieldErrors.${reason}`);
      return t(`errors.${error.code}`);
    },
    [t],
  );
}

/**
 * Runs a server action and reports failures as a toast. Returns the data on
 * success, or undefined. A rejected call (network error) counts as UNKNOWN.
 */
export function useRunAction() {
  const toast = useToast();
  const message = useErrorMessage();
  return useCallback(
    async <T,>(call: Promise<ActionResult<T>>, { success }: { success?: string } = {}): Promise<{ data: T } | undefined> => {
      let result: ActionResult<T>;
      try {
        result = await call;
      } catch {
        result = { ok: false, error: { code: "UNKNOWN" } };
      }
      if (!result.ok) {
        toast.show({ message: message(result.error), tone: "error" });
        return undefined;
      }
      if (success) toast.show({ message: success });
      return { data: result.data };
    },
    [toast, message],
  );
}
