import type { Language } from "@/lib/languages";

/**
 * The fixed texts of the invoice kit, with the wording from the plan. A row in
 * text_templates replaces a default, globally or for one client or project.
 * Client-safe, so the template editor can show the defaults.
 */

export const TEMPLATE_KEYS = [
  "introduction",
  "positionDescription",
  "paymentTerms",
  "closingText",
  "taxNoteEu",
  "taxNoteThirdCountry",
  "emailSubject",
  "emailBody",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

/** The text of every template in both languages, as it applies to one kit. */
export type ResolvedTemplates = Record<TemplateKey, Record<Language, string>>;

export const PLACEHOLDERS = [
  "monat",
  "jahr",
  "zeitraum_von",
  "zeitraum_bis",
  "faellig_am",
  "zahlungsziel",
  "anrede",
  "rechnungsnummer",
  "projekt",
  "schwerpunkte",
] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

/** Placeholders each text can use, for the editor's hints. */
export const TEMPLATE_PLACEHOLDERS: Record<TemplateKey, readonly Placeholder[]> = {
  introduction: ["monat", "jahr", "zeitraum_von", "zeitraum_bis", "projekt"],
  positionDescription: ["schwerpunkte", "monat", "jahr", "projekt"],
  paymentTerms: ["zahlungsziel", "faellig_am"],
  closingText: ["faellig_am", "zahlungsziel", "monat", "jahr"],
  taxNoteEu: [],
  taxNoteThirdCountry: [],
  emailSubject: ["rechnungsnummer", "monat", "jahr", "projekt"],
  emailBody: ["anrede", "rechnungsnummer", "monat", "jahr", "zeitraum_von", "zeitraum_bis", "faellig_am", "projekt"],
};

export const DEFAULT_TEMPLATES: Record<TemplateKey, Record<Language, string>> = {
  introduction: {
    de: "Vielen Dank für die vertrauensvolle Zusammenarbeit. Für meine im {monat} {jahr} erbrachten Leistungen stelle ich Ihnen folgende Positionen in Rechnung:",
    en: "Thank you for the continued collaboration. For the services I provided in {monat} {jahr}, I am invoicing the following items:",
  },
  positionDescription: {
    de: "Leistungen im {monat} {jahr}: {schwerpunkte}. Abrechnung nach Aufwand gemäß Zeiterfassung.",
    en: "Services in {monat} {jahr}: {schwerpunkte}. Billed by time spent according to time records.",
  },
  paymentTerms: {
    de: "Zahlbar innerhalb von {zahlungsziel} Tagen ohne Abzug.",
    en: "Payable within {zahlungsziel} days without deduction.",
  },
  closingText: {
    de: "Bitte überweisen Sie den Rechnungsbetrag bis zum {faellig_am} auf das unten genannte Konto. Bei Rückfragen zur Rechnung melden Sie sich gerne jederzeit.",
    en: "Please transfer the invoice amount to the account stated below by {faellig_am}. If you have any questions about this invoice, feel free to contact me at any time.",
  },
  taxNoteEu: {
    de: "Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge).",
    en: "Reverse charge, the recipient of the service is liable for VAT.",
  },
  taxNoteThirdCountry: {
    de: "Nicht steuerbare Leistung gemäß § 3a UStG.",
    en: "Service not taxable in Germany under Section 3a UStG.",
  },
  emailSubject: {
    de: "Rechnung {rechnungsnummer} für {monat} {jahr}",
    en: "Invoice {rechnungsnummer} for {monat} {jahr}",
  },
  emailBody: {
    de: "{anrede},\n\nanbei erhalten Sie meine Rechnung {rechnungsnummer} über die im {monat} {jahr} erbrachten Leistungen.\n\nVielen Dank für die gute Zusammenarbeit.\n\nMit freundlichen Grüßen\nMarcel Kück",
    en: "{anrede},\n\nplease find attached my invoice {rechnungsnummer} for the services provided in {monat} {jahr}.\n\nThank you for the good collaboration.\n\nKind regards\nMarcel Kück",
  },
};

/**
 * Fills `{placeholder}`s. Unknown placeholders and ones without a value stay
 * as they are, so a typo in a template is visible in the kit.
 */
export function renderTemplate(body: string, values: Partial<Record<Placeholder, string>>): string {
  return body.replace(/\{([a-z_]+)\}/g, (match, name: string) => {
    const value = values[name as Placeholder];
    return value === undefined ? match : value;
  });
}
