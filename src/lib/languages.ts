/** Languages of invoices and invoice texts. Client-safe. */
export const LANGUAGES = ["de", "en"] as const;
export type Language = (typeof LANGUAGES)[number];
