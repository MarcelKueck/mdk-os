import { pgEnum } from "drizzle-orm/pg-core";

/** Enums shared by more than one module. Module-only enums live in the module's schema.ts. */

export const LANGUAGES = ["de", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Language of invoices and invoice texts. */
export const languageEnum = pgEnum("invoice_language", LANGUAGES);
