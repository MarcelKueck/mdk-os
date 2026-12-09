import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { auditLog } from "@/lib/audit/schema";
import { createContext, type ServiceContext } from "@/lib/service";

export const TEST_ACTOR = "test-user";

export function testDb(): Db {
  return getDb();
}

/** Empties every table. The schema and migrations stay. */
export async function truncateAll(): Promise<void> {
  const db = getDb();
  const rows = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  if (rows.length === 0) return;
  const tables = rows.map((r) => `"public"."${r.tablename}"`).join(", ");
  await db.execute(sql.raw(`truncate table ${tables} restart identity cascade`));
}

/**
 * A service context on the test database. Pass a fixed instant (or a clock
 * function) to pin "now", e.g. to a month boundary or a DST change.
 */
export function testContext(now?: Date | (() => Date)): ServiceContext {
  const clock = now === undefined ? () => new Date() : typeof now === "function" ? now : () => new Date(now);
  return createContext(getDb(), TEST_ACTOR, clock);
}

/** A clock that can be moved forward, for timer tests. */
export function movableClock(start: Date) {
  let current = start.getTime();
  return {
    now: () => new Date(current),
    set: (instant: Date | string) => {
      current = new Date(instant).getTime();
    },
    advanceMinutes: (minutes: number) => {
      current += minutes * 60_000;
    },
  };
}

/** All audit rows, oldest first. */
export async function auditRows() {
  return getDb().select().from(auditLog).orderBy(auditLog.id);
}
