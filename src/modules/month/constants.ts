/** Values of the month module's enums and brick keys. Client-safe, so components can use them. */

import type { Language } from "@/lib/languages";

export const MONTH_REPORT_STATUSES = ["open", "sent", "closed"] as const;
export type MonthReportStatus = (typeof MONTH_REPORT_STATUSES)[number];

export const INVOICE_KIT_STATUSES = ["draft", "ready", "invoiced"] as const;
export type InvoiceKitStatus = (typeof INVOICE_KIT_STATUSES)[number];

/**
 * The bricks of an invoice kit in the order of the Lexware Office invoice
 * form. The three position bricks repeat once per project.
 */
export const BRICK_KEYS = [
  "customer",
  "invoiceDate",
  "servicePeriod",
  "introduction",
  "positionTitle",
  "positionDescription",
  "positionQuantity",
  "paymentTerms",
  "closingText",
  "projectNote",
  "taxNote",
  "controlTotals",
  "emailSubject",
  "emailBody",
] as const;
export type BrickKey = (typeof BRICK_KEYS)[number];

/** Bricks that exist once per project. */
export const POSITION_BRICKS = ["positionTitle", "positionDescription", "positionQuantity"] as const satisfies readonly BrickKey[];

/**
 * Bricks whose text is pasted as it is and may be edited. The others hold
 * computed values (dates, quantities, totals); they change through the
 * entries, rates and settings, not by hand.
 */
export const EDITABLE_BRICKS = [
  "introduction",
  "positionTitle",
  "positionDescription",
  "paymentTerms",
  "closingText",
  "projectNote",
  "taxNote",
  "emailSubject",
  "emailBody",
] as const satisfies readonly BrickKey[];

export function isEditableBrick(key: BrickKey): boolean {
  return (EDITABLE_BRICKS as readonly BrickKey[]).includes(key);
}

/** Where a brick's text came from. */
export const BRICK_SOURCES = ["fixed", "computed", "ai", "edited"] as const;
export type BrickSource = (typeof BRICK_SOURCES)[number];

/** Single values of a brick that go into separate Lexware form fields. */
export const BRICK_FIELD_KEYS = [
  "name",
  "customerNumber",
  "date",
  "from",
  "to",
  "quantity",
  "unit",
  "unitPrice",
  "vatRate",
  "net",
  "vat",
  "gross",
] as const;
export type BrickFieldKey = (typeof BRICK_FIELD_KEYS)[number];

export type BrickField = { key: BrickFieldKey; value: string };

/** One text brick of an invoice kit, as stored in invoice_kits.bricks. */
export type InvoiceBrick = {
  key: BrickKey;
  language: Language;
  text: string;
  source: BrickSource;
  /** Locked bricks are never overwritten by regeneration. Edited bricks are locked. */
  locked: boolean;
  /** Set for the per-project bricks. */
  projectId?: string;
  /** Values in the format the Lexware form expects, each copied on its own. */
  fields?: BrickField[];
  /** AI bricks: the focus areas the text was built from. */
  focus?: string[];
  /** Edited bricks: the generated text the edit replaced, so it can be reset. */
  original?: { text: string; source: Exclude<BrickSource, "edited">; focus?: string[] };
};

/** Identifies a brick within a kit. */
export type BrickRef = { key: BrickKey; language: Language; projectId?: string | null };

export function brickId(ref: BrickRef): string {
  return `${ref.key}:${ref.language}:${ref.projectId ?? ""}`;
}
