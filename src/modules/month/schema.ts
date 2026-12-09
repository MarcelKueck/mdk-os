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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { languageEnum } from "../../db/enums";
import { clients } from "../crm/schema";
import { INVOICE_KIT_STATUSES, MONTH_REPORT_STATUSES, type InvoiceBrick } from "./constants";

/** Month-end tables: one report per month and one invoice kit per client and month. */

export { INVOICE_KIT_STATUSES, MONTH_REPORT_STATUSES } from "./constants";
export type { BrickSource, InvoiceBrick, InvoiceKitStatus, MonthReportStatus } from "./constants";

export const monthReportStatusEnum = pgEnum("month_report_status", MONTH_REPORT_STATUSES);
export const invoiceKitStatusEnum = pgEnum("invoice_kit_status", INVOICE_KIT_STATUSES);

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
    /** The summary and checks as the month-end job saw them, and sent them when emailed_at is set. Set once the job is done. */
    snapshot: jsonb("snapshot"),
    /** When a month-end run started on this month; another run waits until it finishes or is 15 minutes old. */
    jobStartedAt: timestamp("job_started_at", { withTimezone: true }),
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
    /** The invoice created from this kit in Lexware Office, first as a draft. */
    lexwareInvoiceId: text("lexware_invoice_id"),
    /** Lexware's voucher status as last seen: draft, open, paid, paidoff, voided. */
    lexwareStatus: text("lexware_status"),
    /** Lexware's own totals for the invoice, to compare with the kit's control totals. */
    lexwareNet: numeric("lexware_net", { precision: 12, scale: 2 }),
    lexwareGross: numeric("lexware_gross", { precision: 12, scale: 2 }),
    /** From Lexware's payments: what is still open, and when it was paid in full. */
    lexwareOpenAmount: numeric("lexware_open_amount", { precision: 12, scale: 2 }),
    lexwarePaidAt: timestamp("lexware_paid_at", { withTimezone: true }),
    /** When the app last asked Lexware about the invoice. */
    lexwareCheckedAt: timestamp("lexware_checked_at", { withTimezone: true }),
    /** Entries changed after the kit was generated: its AI texts may need a new look. */
    stale: boolean("stale").notNull().default(false),
    /** When the texts were last generated. */
    generatedAt: timestamp("generated_at", { withTimezone: true }),
    invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("invoice_kits_client_period_unique").on(t.clientId, t.period),
    uniqueIndex("invoice_kits_invoice_number_unique")
      .on(t.invoiceNumber)
      .where(sql`${t.invoiceNumber} is not null`),
    uniqueIndex("invoice_kits_lexware_invoice_unique")
      .on(t.lexwareInvoiceId)
      .where(sql`${t.lexwareInvoiceId} is not null`),
    index("invoice_kits_period_idx").on(t.period),
    check("invoice_kits_period_format", sql`${t.period} ~ ${sql.raw(`'${PERIOD_CHECK}'`)}`),
  ],
);

export type MonthReport = typeof monthReports.$inferSelect;
export type InvoiceKit = typeof invoiceKits.$inferSelect;
