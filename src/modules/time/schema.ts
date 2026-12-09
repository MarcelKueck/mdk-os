import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { projects } from "../crm/schema";
import { invoiceKits } from "../month/schema";

/**
 * Tracked time. Three shapes, enforced by a check constraint:
 *
 * - running timer:  started_at set, ended_at empty, duration empty
 * - timed entry:    started_at and ended_at set, duration = whole minutes between them
 * - duration only:  started_at and ended_at empty, duration set
 *
 * `local_date` is the Europe/Berlin calendar date the entry belongs to (its
 * local start date), so month and day grouping never depends on the server's
 * time zone.
 */
export const timeEntries = pgTable(
  "time_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Empty is allowed while tracking; month-end flags it. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "restrict" }),
    description: text("description").notNull().default(""),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    durationMinutes: integer("duration_minutes"),
    localDate: date("local_date", { mode: "string" }).notNull(),
    billable: boolean("billable").notNull().default(true),
    billed: boolean("billed").notNull().default(false),
    locked: boolean("locked").notNull().default(false),
    invoiceKitId: uuid("invoice_kit_id").references(() => invoiceKits.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Only one running timer at a time.
    uniqueIndex("time_entries_single_running")
      .on(sql`(true)`)
      .where(sql`${t.startedAt} is not null and ${t.endedAt} is null`),
    index("time_entries_local_date_idx").on(t.localDate),
    index("time_entries_project_idx").on(t.projectId),
    index("time_entries_invoice_kit_idx").on(t.invoiceKitId),
    check(
      "time_entries_shape",
      sql`(${t.startedAt} is not null and ${t.endedAt} is null and ${t.durationMinutes} is null)
        or (${t.startedAt} is null and ${t.endedAt} is null and ${t.durationMinutes} is not null)
        or (${t.startedAt} is not null and ${t.endedAt} is not null and ${t.endedAt} >= ${t.startedAt} and ${t.durationMinutes} is not null)`,
    ),
    check("time_entries_duration_non_negative", sql`${t.durationMinutes} >= 0`),
  ],
);

export type TimeEntry = typeof timeEntries.$inferSelect;
export type NewTimeEntry = typeof timeEntries.$inferInsert;
