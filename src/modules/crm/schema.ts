import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { languageEnum } from "../../db/enums";

export const TAX_CASES = ["domestic", "eu_reverse_charge", "third_country"] as const;
export type TaxCase = (typeof TAX_CASES)[number];
export const taxCaseEnum = pgEnum("tax_case", TAX_CASES);

/** How billed hours are rounded, once per project and month. */
export const ROUNDING_RULES = ["none", "up_15", "up_30", "up_60"] as const;
export type RoundingRule = (typeof ROUNDING_RULES)[number];
export const roundingRuleEnum = pgEnum("rounding_rule", ROUNDING_RULES);

export const PROJECT_STATUSES = ["active", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const projectStatusEnum = pgEnum("project_status", PROJECT_STATUSES);

export const SALUTATIONS = ["mr", "ms", "none"] as const;
export type Salutation = (typeof SALUTATIONS)[number];
export const salutationEnum = pgEnum("salutation", SALUTATIONS);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/** Companies Marcel works for. Empty invoicing fields fall back to the settings. */
export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Full name as it appears on invoices, e.g. "4motionsports GmbH". */
    name: text("name").notNull(),
    legalForm: text("legal_form"),
    address: text("address"),
    vatId: text("vat_id"),
    /** Lexware Office "Kundennummer". */
    customerNumber: text("customer_number"),
    lexwareContactId: text("lexware_contact_id"),
    invoiceLanguage: languageEnum("invoice_language").notNull().default("de"),
    taxCase: taxCaseEnum("tax_case").notNull().default("domestic"),
    defaultHourlyRate: numeric("default_hourly_rate", { precision: 10, scale: 2 }),
    paymentTermDays: integer("payment_term_days"),
    roundingRule: roundingRuleEnum("rounding_rule"),
    color: text("color").notNull().default("#5b7bd5"),
    notes: text("notes"),
    archived: boolean("archived").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("clients_name_unique").on(sql`lower(${t.name})`),
    uniqueIndex("clients_customer_number_unique")
      .on(t.customerNumber)
      .where(sql`${t.customerNumber} is not null`),
    check("clients_payment_term_days_range", sql`${t.paymentTermDays} between 0 and 365`),
    check("clients_rate_non_negative", sql`${t.defaultHourlyRate} >= 0`),
  ],
);

/** People at a client. At most one billing contact per client. */
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    salutation: salutationEnum("salutation").notNull().default("none"),
    email: text("email"),
    phone: text("phone"),
    isBillingContact: boolean("is_billing_contact").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("contacts_client_idx").on(t.clientId),
    uniqueIndex("contacts_one_billing_contact")
      .on(t.clientId)
      .where(sql`${t.isBillingContact}`),
  ],
);

/** Work for a client. Empty rate and colour fall back to the client's. */
export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    status: projectStatusEnum("status").notNull().default("active"),
    hourlyRate: numeric("hourly_rate", { precision: 10, scale: 2 }),
    color: text("color"),
    billableDefault: boolean("billable_default").notNull().default(true),
    invoiceTitleDe: text("invoice_title_de"),
    invoiceTitleEn: text("invoice_title_en"),
    scopeNoteDe: text("scope_note_de"),
    scopeNoteEn: text("scope_note_en"),
    closingNoteDe: text("closing_note_de"),
    closingNoteEn: text("closing_note_en"),
    /** Optional total budget for the project, in hours. */
    budgetHours: numeric("budget_hours", { precision: 8, scale: 2 }),
    archived: boolean("archived").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("projects_client_idx").on(t.clientId),
    uniqueIndex("projects_client_name_unique").on(t.clientId, sql`lower(${t.name})`),
    check("projects_rate_non_negative", sql`${t.hourlyRate} >= 0`),
    check("projects_budget_positive", sql`${t.budgetHours} > 0`),
  ],
);

export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;
export type Contact = typeof contacts.$inferSelect;
export type NewContact = typeof contacts.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
