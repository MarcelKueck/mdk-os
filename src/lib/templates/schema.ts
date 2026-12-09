import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { languageEnum } from "../../db/enums";
import { clients, projects } from "../../modules/crm/schema";

/**
 * Fixed invoice texts with placeholders such as {monat} or {faellig_am}.
 * A row without client and project is the global text; a row with one of them
 * overrides it for that client or project. Used from phase 2 on.
 */
export const textTemplates = pgTable(
  "text_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    language: languageEnum("language").notNull(),
    body: text("body").notNull(),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("text_templates_scope_unique")
      .on(t.key, t.language, t.clientId, t.projectId)
      .nullsNotDistinct(),
    check("text_templates_single_scope", sql`num_nonnulls(${t.clientId}, ${t.projectId}) <= 1`),
  ],
);

export type TextTemplate = typeof textTemplates.$inferSelect;
