import { pgEnum } from "drizzle-orm/pg-core";
import { LANGUAGES } from "../lib/languages";

/** Enums shared by more than one module. Module-only enums live in the module's schema.ts. */

export { LANGUAGES, type Language } from "../lib/languages";

/** Language of invoices and invoice texts. */
export const languageEnum = pgEnum("invoice_language", LANGUAGES);
