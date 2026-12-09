import "server-only";
import { z } from "zod";
import { getDb } from "@/db/client";
import { getSession, isFullyAuthenticated } from "@/lib/auth/session";
import { createContext, isServiceError, type ServiceContext, type ServiceErrorCode } from "@/lib/service";

/** What every server action returns. Errors carry a code the UI translates. */
export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: ActionError };

export type ActionError = {
  code: ServiceErrorCode | "UNAUTHORIZED" | "UNKNOWN";
  field?: string;
  details?: Record<string, string | number>;
};

/**
 * Runs a server action body: checks the session (every action does), builds
 * the service context with the user as actor, validates nothing itself, and
 * turns service and validation errors into an ActionResult.
 */
export async function runAction<T>(body: (ctx: ServiceContext) => Promise<T>): Promise<ActionResult<T>> {
  const session = await getSession();
  if (!isFullyAuthenticated(session)) {
    return { ok: false, error: { code: "UNAUTHORIZED" } };
  }
  try {
    const ctx = createContext(getDb(), session.user.id);
    return { ok: true, data: await body(ctx) };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

export function toActionError(error: unknown): ActionError {
  if (isServiceError(error)) {
    return { code: error.code, field: error.field, details: error.details };
  }
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return { code: "VALIDATION", field: issue?.path.join(".") || undefined };
  }
  console.error("Unexpected action error", error);
  return { code: "UNKNOWN" };
}
