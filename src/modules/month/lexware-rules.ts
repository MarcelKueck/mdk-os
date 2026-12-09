/**
 * When a kit can go to Lexware, and how its invoice is opened there.
 * Client-safe, so the kit card and the service apply the same rules.
 */

import type { TaxCase } from "@/modules/crm/constants";
import type { InvoiceKitStatus } from "./constants";

/** Lexware states after which nothing changes any more. */
export const LEXWARE_FINAL_STATUSES = ["paid", "paidoff", "voided"] as const;

export function isLexwarePaid(status: string | null | undefined): boolean {
  return status === "paid" || status === "paidoff";
}

/** Why a kit cannot get a Lexware draft right now. */
export type LexwareBlocker = "invoiced" | "exists" | "taxCase" | "noContact" | "notReady";

export function lexwareDraftBlocker(kit: {
  status: InvoiceKitStatus;
  lexwareInvoiceId: string | null;
  taxCase: TaxCase;
  lexwareContact: boolean;
}): LexwareBlocker | null {
  if (kit.status === "invoiced") return "invoiced";
  if (kit.lexwareInvoiceId) return "exists";
  // First version: reverse charge and third-country invoices stay on copy and paste until verified.
  if (kit.taxCase !== "domestic") return "taxCase";
  if (!kit.lexwareContact) return "noContact";
  if (kit.status !== "ready") return "notReady";
  return null;
}

/** The documented deep link: drafts open in the editor, finalised invoices in the view. */
export function lexwareInvoiceUrl(appUrl: string, invoiceId: string, status: string | null): string {
  const mode = !status || status === "draft" ? "edit" : "view";
  return `${appUrl}/permalink/invoices/${mode}/${encodeURIComponent(invoiceId)}`;
}
