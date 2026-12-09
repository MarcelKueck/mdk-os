import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { languageEnum } from "../../db/enums";
import { clients } from "../crm/schema";

/**
 * Month-end tables. The month module ships in phase 2; the tables are part of
 * the first migration so the data model is complete from the start.
 */

export const MONTH_REPORT_STATUSES = ["open", "sent", "closed"] as const;
export type MonthReportStatus = (typeof MONTH_REPORT_STATUSES)[number];
export const monthReportStatusEnum = pgEnum("month_report_status", MONTH_REPORT_STATUSES);

export const INVOICE_KIT_STATUSES = ["draft", "ready", "invoiced"] as const;
export type InvoiceKitStatus = (typeof INVOICE_KIT_STATUSES)[number];
export const invoiceKitStatusEnum = pgEnum("invoice_kit_status", INVOICE_KIT_STATUSES);

/** Where a brick's text came from. */
export type BrickSource = "fixed" | "computed" | "ai" | "edited";

/** One text brick of an invoice kit, in the order of the Lexware Office form. */
export type InvoiceBrick = {
  key: string;
  text: string;
  source: BrickSource;
  /** Locked bricks are never overwritten by regeneration. */
  locked: boolean;
  /** Set for per-project bricks (position title, description, quantity line). */
  projectId?: string;
};

const PERIOD_CHECK = "^[0-9]{4}-(0[1-9]|1[0-2])$";

/** One per month. */
export const monthReports = pgTable(
  "month_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "YYYY-MM" */
    period: text("period").notNull().unique(),
    status: monthReportStatusEnum("status").notNull().default("open"),
    generatedAt: timestamp("generated_at", { withTimezone: true }),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    /** The summary as it was sent. */
    snapshot: jsonb("snapshot"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("month_reports_period_format", sql`${t.period} ~ ${sql.raw(`'${PERIOD_CHECK}'`)}`)],
);

/** One per client and month. Totals are decimals, never floats. */
export const invoiceKits = pgTable(
  "invoice_kits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    /** "YYYY-MM" */
    period: text("period").notNull(),
    language: languageEnum("language").notNull(),
    status: invoiceKitStatusEnum("status").notNull().default("draft"),
    bricks: jsonb("bricks").$type<InvoiceBrick[]>().notNull().default([]),
    totalNet: numeric("total_net", { precision: 12, scale: 2 }),
    totalVat: numeric("total_vat", { precision: 12, scale: 2 }),
    totalGross: numeric("total_gross", { precision: 12, scale: 2 }),
    invoiceNumber: text("invoice_number"),
    lexwareInvoiceId: text("lexware_invoice_id"),
    stale: boolean("stale").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("invoice_kits_client_period_unique").on(t.clientId, t.period),
    index("invoice_kits_period_idx").on(t.period),
    check("invoice_kits_period_format", sql`${t.period} ~ ${sql.raw(`'${PERIOD_CHECK}'`)}`),
  ],
);

export type MonthReport = typeof monthReports.$inferSelect;
export type InvoiceKit = typeof invoiceKits.$inferSelect;
