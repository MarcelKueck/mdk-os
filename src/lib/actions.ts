import "server-only";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import type { ActionError, ActionResult } from "@/lib/action-result";
import { getSession, isFullyAuthenticated } from "@/lib/auth/session";
import { createContext, isServiceError, type ServiceContext } from "@/lib/service";
import { FIELD_ERRORS, type FieldError } from "@/lib/action-result";

export type { ActionError, ActionResult } from "@/lib/action-result";

/**
 * Runs a server action body: checks the session (every action does), builds
 * the service context with the user as actor and turns service and
 * validation errors into an ActionResult. Validation itself happens in the
 * service functions.
 *
 * With `refresh`, a successful change refreshes the page the action was
 * called from, so lists, totals and the timer bar show the new state.
 */
export async function runAction<T>(
  body: (ctx: ServiceContext) => Promise<T>,
  { refresh: refreshPage = false }: { refresh?: boolean } = {},
): Promise<ActionResult<T>> {
  const session = await getSession();
  if (!isFullyAuthenticated(session)) {
    return { ok: false, error: { code: "UNAUTHORIZED" } };
  }
  try {
    const ctx = createContext(getDb(), session.user.id);
    const data = await body(ctx);
    if (refreshPage) refresh();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Shorthand for actions that change data. */
export function runMutation<T>(body: (ctx: ServiceContext) => Promise<T>): Promise<ActionResult<T>> {
  return runAction(body, { refresh: true });
}

export function toActionError(error: unknown): ActionError {
  if (isServiceError(error)) {
    return { code: error.code, field: error.field, details: error.details };
  }
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    if (!issue) return { code: "VALIDATION" };
    return { code: "VALIDATION", field: issue.path.join(".") || undefined, details: { reason: fieldReason(issue) } };
  }
  console.error("Unexpected action error", error);
  return { code: "UNKNOWN" };
}

/** The translatable reason for a validation issue. */
function fieldReason(issue: z.core.$ZodIssue): FieldError {
  if ((FIELD_ERRORS as readonly string[]).includes(issue.message)) return issue.message as FieldError;
  if (issue.code === "too_big") return issue.origin === "string" ? "tooLong" : "range";
  if (issue.code === "too_small") return issue.origin === "string" ? "required" : "range";
  return "invalid";
}
