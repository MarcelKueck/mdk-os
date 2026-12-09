import type { Db } from "@/db/client";

/**
 * Who performs a change: the user's id, or a fixed name for automated work.
 * Written to every audit_log row.
 */
export type Actor = string;

export const SYSTEM_ACTORS = {
  system: "system",
  cron: "cron",
  seed: "seed",
} as const;

/**
 * What every service function receives besides its typed input: the database,
 * the acting user and a clock. Pages, server actions, cron routes and tests all
 * build one of these and call the same plain functions.
 */
export type ServiceContext = {
  db: Db;
  actor: Actor;
  /** Current time. Injectable so tests can pin month boundaries and DST changes. */
  now: () => Date;
};

export function createContext(db: Db, actor: Actor, now: () => Date = () => new Date()): ServiceContext {
  return { db, actor, now };
}

/** Error codes services raise. The UI translates them via the "errors" messages. */
export const SERVICE_ERROR_CODES = [
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
  "LOCKED",
  "IN_USE",
  "TIMER_RUNNING",
  "NO_TIMER_RUNNING",
  "AI_NOT_CONFIGURED",
  "AI_FAILED",
  "MAIL_NOT_CONFIGURED",
  "MAIL_FAILED",
  "LEXWARE_NOT_CONFIGURED",
  "LEXWARE_FAILED",
] as const;
export type ServiceErrorCode = (typeof SERVICE_ERROR_CODES)[number];

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  /** Optional field name for form errors, and extra data for the message. */
  readonly field?: string;
  readonly details?: Record<string, string | number>;

  constructor(
    code: ServiceErrorCode,
    message?: string,
    options: { field?: string; details?: Record<string, string | number> } = {},
  ) {
    super(message ?? code);
    this.name = "ServiceError";
    this.code = code;
    this.field = options.field;
    this.details = options.details;
  }
}

export function isServiceError(error: unknown): error is ServiceError {
  return error instanceof ServiceError;
}

/** Postgres unique violation, e.g. a duplicate client name. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const pg = findPgError(error);
  if (!pg || pg.code !== "23505") return false;
  return constraint ? pg.constraint_name === constraint : true;
}

/** Postgres foreign key violation, e.g. deleting a project that has entries. */
export function isForeignKeyViolation(error: unknown): boolean {
  return findPgError(error)?.code === "23503";
}

type PgError = { code?: string; constraint_name?: string };

function findPgError(error: unknown): PgError | undefined {
  // Drizzle wraps driver errors; the Postgres error sits in `cause`.
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth++) {
    if (typeof current === "object" && current !== null && "code" in current) {
      const code = (current as PgError).code;
      if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return current as PgError;
    }
    current = typeof current === "object" && current !== null ? (current as { cause?: unknown }).cause : undefined;
  }
  return undefined;
}
