import type { DbOrTx } from "@/db/client";
import type { Actor } from "@/lib/service";
import { auditLog } from "./schema";

export type AuditEntry = {
  action: string;
  entity: string;
  entityId?: string | null;
  /** Free-form details. For updates: the changed fields before and after. */
  payload?: unknown;
};

/**
 * Writes one audit_log row. Call it inside the transaction of the change it
 * describes, so the change and its log entry commit or fail together.
 */
export async function writeAudit(db: DbOrTx, actor: Actor, entry: AuditEntry): Promise<void> {
  await db.insert(auditLog).values({
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    payload: entry.payload === undefined ? null : toJson(entry.payload),
    actor,
  });
}

/**
 * For update logs: the fields that actually changed, with old and new values.
 * Returns null when nothing changed.
 */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): { before: Partial<T>; after: Partial<T> } | null {
  const changedBefore: Partial<T> = {};
  const changedAfter: Partial<T> = {};
  let changed = false;
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (key === "updatedAt") continue;
    const a = normalize(before[key]);
    const b = normalize(after[key]);
    if (a !== b) {
      changed = true;
      changedBefore[key] = before[key];
      changedAfter[key] = after[key] as T[keyof T];
    }
  }
  return changed ? { before: changedBefore, after: changedAfter } : null;
}

function normalize(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value === undefined) return null;
  return value;
}

/** Dates become ISO strings; everything else must already be JSON-safe. */
function toJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}
