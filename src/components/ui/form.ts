"use client";

import { useCallback, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action-result";
import { useErrorMessage } from "./use-action";

/** The form's fields as strings, the way the service schemas accept them. Checked boxes send "on". */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of new FormData(form)) if (typeof value === "string") values[key] = value;
  return values;
}

type FormError = { field?: string; message: string };

/**
 * Submits a form through a server action and keeps the error for display:
 * next to its field when the action names one, otherwise above the buttons.
 * `conflict` gives a specific message for duplicates, e.g. a taken name.
 */
export function useActionForm({ conflict }: { conflict?: (field: string) => string | undefined } = {}) {
  const errorMessage = useErrorMessage();
  const [error, setError] = useState<FormError | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = useCallback(
    <T,>(call: () => Promise<ActionResult<T>>, onSuccess: (data: T) => void) => {
      setError(null);
      startTransition(async () => {
        let result: ActionResult<T>;
        try {
          result = await call();
        } catch {
          result = { ok: false, error: { code: "UNKNOWN" } };
        }
        if (result.ok) return onSuccess(result.data);
        const { field, code } = result.error;
        const specific = code === "CONFLICT" && field ? conflict?.(field) : undefined;
        setError({ field, message: specific ?? errorMessage(result.error) });
      });
    },
    [conflict, errorMessage],
  );

  /** The error for one field, if it belongs there. */
  const fieldError = (field: string) => (error?.field === field ? error.message : undefined);
  /** The error if it belongs to none of the given fields. */
  const generalError = (fields: readonly string[]) =>
    error && (!error.field || !fields.includes(error.field)) ? error.message : null;

  return { submit, pending, fieldError, generalError, clearError: () => setError(null) };
}
