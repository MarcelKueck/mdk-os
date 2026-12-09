import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Everything editable in the settings page, as key and value pairs. The value
 * types and defaults live in code (src/lib/settings/index.ts); a missing row
 * means "default".
 */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
