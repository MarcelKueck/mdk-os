import { bigint, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Who changed what. Every mutation writes one row in the same transaction. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    /** For example "create", "update", "delete", "restore", "start", "stop", "import". */
    action: text("action").notNull(),
    /** For example "client", "project", "time_entry". */
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    payload: jsonb("payload"),
    /** User id, or "system" / "cron" / "seed" for automated changes. */
    actor: text("actor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_log_entity_idx").on(t.entity, t.entityId),
    index("audit_log_created_at_idx").on(t.createdAt),
  ],
);

export type AuditLogRow = typeof auditLog.$inferSelect;
