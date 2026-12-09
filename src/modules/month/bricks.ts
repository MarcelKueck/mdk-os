import type { Decimal } from "@/lib/decimal";
import { LANGUAGES, type Language } from "@/lib/languages";
import { renderTemplate, type Placeholder, type ResolvedTemplates } from "@/lib/templates/defaults";
import { addDays, periodRange, type Period, type PlainDate } from "@/lib/time-zone";
import type { Salutation, TaxCase } from "@/modules/crm/constants";
import type { InvoiceTotals } from "./calc";
import { brickId, type BrickField, type BrickRef, type InvoiceBrick } from "./constants";
import {
  amountText,
  controlTotalsText,
  germanDate,
  invoiceDateText,
  monthName,
  percentText,
  priceText,
  quantityText,
  servicePeriodText,
} from "./format";

/**
 * Builds the text bricks of an invoice kit, in the order of the Lexware
 * Office form, for both languages. Pure: everything comes in as data.
 *
 * Fixed and computed bricks are always built from the current data. Stored
 * bricks win where they must: locked (edited) bricks keep their text, and AI
 * descriptions keep their focus areas and are rendered with the current
 * template. Without an AI text, a description falls back to the project's
 * standing scope note.
 */

export type BrickPosition = {
  projectId: string;
  /** Position title per language: the project's invoice title, else its name. */
  title: Record<Language, string>;
  scopeNote: Record<Language, string | null>;
  closingNote: Record<Language, string | null>;
  quantity: Decimal;
  rate: Decimal | null;
  vatRatePercent: Decimal;
};

export type BrickContact = { name: string; salutation: Salutation } | null;

export type BrickInputs = {
  period: Period;
  client: { name: string; customerNumber: string | null; taxCase: TaxCase };
  contact: BrickContact;
  positions: BrickPosition[];
  /** Null when a rate is missing. */
  totals: InvoiceTotals | null;
  invoiceDate: PlainDate;
  paymentTermDays: number;
  unitLabel: Record<Language, string>;
  templates: ResolvedTemplates;
  invoiceNumber: string | null;
};

export type InvoiceDateRule = "first_of_next_month" | "last_of_month";

/** The invoice date for a month: by default the 1st of the following month. */
export function invoiceDateFor(period: Period, rule: InvoiceDateRule): PlainDate {
  const { to } = periodRange(period);
  return rule === "last_of_month" ? to : addDays(to, 1);
}

/** "Sehr geehrter Herr Brunner" / "Dear Mr Brunner"; without a contact the general form. */
export function salutationText(contact: BrickContact, language: Language): string {
  const surname = contact ? surnameOf(contact.name) : "";
  if (!contact || contact.salutation === "none" || !surname) {
    return language === "de" ? "Sehr geehrte Damen und Herren" : "Dear Sir or Madam";
  }
  if (language === "de") return contact.salutation === "mr" ? `Sehr geehrter Herr ${surname}` : `Sehr geehrte Frau ${surname}`;
  return contact.salutation === "mr" ? `Dear Mr ${surname}` : `Dear Ms ${surname}`;
}

/** "Lucas Brunner" → "Brunner"; "Ursula von der Leyen" → "von der Leyen". */
export function surnameOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words[0] ?? "";
  const particle = words.findIndex((w, i) => i > 0 && i < words.length - 1 && /^\p{Ll}/u.test(w));
  return words.slice(particle > 0 ? particle : words.length - 1).join(" ");
}

const NUMBER_PLACEHOLDER: Record<Language, string> = { de: "[Rechnungsnummer]", en: "[invoice number]" };

function placeholders(inputs: BrickInputs, language: Language): Partial<Record<Placeholder, string>> {
  const { from, to } = periodRange(inputs.period);
  const due = addDays(inputs.invoiceDate, inputs.paymentTermDays);
  const dateText = (date: PlainDate) => (language === "de" ? germanDate(date) : invoiceDateText(date, "en"));
  return {
    monat: monthName(inputs.period, language),
    jahr: inputs.period.slice(0, 4),
    zeitraum_von: dateText(from),
    zeitraum_bis: dateText(to),
    faellig_am: dateText(due),
    zahlungsziel: String(inputs.paymentTermDays),
    anrede: salutationText(inputs.contact, language),
    rechnungsnummer: inputs.invoiceNumber ?? NUMBER_PLACEHOLDER[language],
    projekt: inputs.positions.map((p) => p.title[language]).join(", "),
  };
}

/** The description text for AI focus areas, in the current template. */
export function descriptionText(inputs: BrickInputs, language: Language, focus: string[], position: BrickPosition): string {
  return renderTemplate(inputs.templates.positionDescription[language], {
    ...placeholders(inputs, language),
    projekt: position.title[language],
    schwerpunkte: focus.join(", "),
  });
}

/** Bricks freshly built from the data, without anything stored. */
export function freshBricks(inputs: BrickInputs, language: Language): InvoiceBrick[] {
  const values = placeholders(inputs, language);
  const template = (key: keyof ResolvedTemplates) => renderTemplate(inputs.templates[key][language], values);
  const { from, to } = periodRange(inputs.period);
  const base = { language, locked: false } as const;
  const bricks: InvoiceBrick[] = [];

  const customerFields: BrickField[] = [{ key: "name", value: inputs.client.name }];
  if (inputs.client.customerNumber) customerFields.push({ key: "customerNumber", value: inputs.client.customerNumber });
  bricks.push({
    ...base,
    key: "customer",
    source: "computed",
    text: inputs.client.customerNumber ? `${inputs.client.name}, Kundennr. ${inputs.client.customerNumber}` : inputs.client.name,
    fields: customerFields,
  });
  bricks.push({
    ...base,
    key: "invoiceDate",
    source: "computed",
    text: invoiceDateText(inputs.invoiceDate, language),
    fields: [{ key: "date", value: germanDate(inputs.invoiceDate) }],
  });
  bricks.push({
    ...base,
    key: "servicePeriod",
    source: "computed",
    text: servicePeriodText(inputs.period, language),
    fields: [
      { key: "from", value: germanDate(from) },
      { key: "to", value: germanDate(to) },
    ],
  });
  bricks.push({ ...base, key: "introduction", source: "fixed", text: template("introduction") });

  for (const position of inputs.positions) {
    const projectId = position.projectId;
    bricks.push({ ...base, key: "positionTitle", source: "fixed", projectId, text: position.title[language] });
    bricks.push({
      ...base,
      key: "positionDescription",
      source: "fixed",
      projectId,
      text: position.scopeNote[language] ?? "",
    });
    const unit = inputs.unitLabel[language];
    bricks.push({
      ...base,
      key: "positionQuantity",
      source: "computed",
      projectId,
      text: [
        quantityText(position.quantity, language),
        unit,
        position.rate ? priceText(position.rate, language) : "—",
        percentText(position.vatRatePercent, language),
      ].join(" · "),
      fields: [
        { key: "quantity", value: quantityText(position.quantity) },
        { key: "unit", value: unit },
        { key: "unitPrice", value: position.rate ? priceText(position.rate) : "" },
        { key: "vatRate", value: percentText(position.vatRatePercent, "de") },
      ],
    });
  }

  bricks.push({ ...base, key: "paymentTerms", source: "fixed", text: template("paymentTerms") });
  bricks.push({ ...base, key: "closingText", source: "fixed", text: template("closingText") });
  for (const position of inputs.positions) {
    const note = position.closingNote[language];
    if (note) bricks.push({ ...base, key: "projectNote", source: "fixed", projectId: position.projectId, text: note });
  }
  if (inputs.client.taxCase !== "domestic") {
    const key = inputs.client.taxCase === "eu_reverse_charge" ? "taxNoteEu" : "taxNoteThirdCountry";
    bricks.push({ ...base, key: "taxNote", source: "fixed", text: template(key) });
  }
  bricks.push({
    ...base,
    key: "controlTotals",
    source: "computed",
    text: inputs.totals ? controlTotalsText(inputs.totals) : "—",
    fields: inputs.totals
      ? [
          { key: "net", value: amountText(inputs.totals.net) },
          { key: "vat", value: amountText(inputs.totals.vat) },
          { key: "gross", value: amountText(inputs.totals.gross) },
        ]
      : [],
  });
  bricks.push({ ...base, key: "emailSubject", source: "fixed", text: template("emailSubject") });
  bricks.push({ ...base, key: "emailBody", source: "fixed", text: template("emailBody") });
  return bricks;
}

/**
 * The kit's bricks in both languages: fresh bricks with the stored ones
 * applied. Stored bricks of projects no longer in the kit are dropped.
 */
export function buildBricks(inputs: BrickInputs, stored: InvoiceBrick[]): InvoiceBrick[] {
  const storedById = new Map(stored.map((b) => [brickId(b), b]));
  const positions = new Map(inputs.positions.map((p) => [p.projectId, p]));
  const result: InvoiceBrick[] = [];
  for (const language of LANGUAGES) {
    for (const fresh of freshBricks(inputs, language)) {
      const saved = storedById.get(brickId(fresh));
      if (saved?.locked) {
        result.push({ ...saved, fields: fresh.fields });
      } else if (fresh.key === "positionDescription" && saved?.source === "ai" && saved.focus?.length) {
        const position = positions.get(fresh.projectId!)!;
        result.push({ ...fresh, source: "ai", focus: saved.focus, text: descriptionText(inputs, language, saved.focus, position) });
      } else {
        result.push(fresh);
      }
    }
  }
  return result;
}

/** The brick a reference points to. */
export function findBrick(bricks: InvoiceBrick[], ref: BrickRef): InvoiceBrick | undefined {
  const id = brickId(ref);
  return bricks.find((b) => brickId(b) === id);
}

/** Bricks of one language, in form order. */
export function bricksIn(bricks: InvoiceBrick[], language: Language): InvoiceBrick[] {
  return bricks.filter((b) => b.language === language);
}
