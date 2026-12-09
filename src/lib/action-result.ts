import type { ServiceErrorCode } from "@/lib/service";

/**
 * What every server action returns. Errors carry a code the UI translates
 * ("errors" messages) and, for invalid input, the field and the reason
 * ("fieldErrors" messages). Client-safe: no dependencies.
 */
export type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: ActionError };

export type ActionError = {
  code: ServiceErrorCode | "UNAUTHORIZED" | "UNKNOWN";
  field?: string;
  /** `reason` is a FieldError for form fields; some services use their own, e.g. the import's file errors. */
  details?: { reason?: string } & Record<string, string | number>;
};

/** Reasons for invalid input. Custom validation issues use one as their message; the UI translates it. */
export const FIELD_ERRORS = [
  "required",
  "invalid",
  "tooLong",
  "decimal",
  "duration",
  "time",
  "date",
  "range",
  "future",
  "needsStart",
] as const;
export type FieldError = (typeof FIELD_ERRORS)[number];

export function isFieldError(reason: unknown): reason is FieldError {
  return typeof reason === "string" && (FIELD_ERRORS as readonly string[]).includes(reason);
}
