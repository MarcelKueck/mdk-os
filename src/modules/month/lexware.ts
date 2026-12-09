import { and, asc, eq, gte, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { toHundredths, type Decimal } from "@/lib/decimal";
import type { Language } from "@/lib/languages";
import {
  LexwareError,
  type LexwareErrorReason,
  lexwareAmount,
  lexwareFailure,
  requireLexware,
  type LexwareClient,
  type LexwareInvoice,
  type LexwareInvoiceDraft,
  type LexwareLineItem,
  type LexwarePayments,
} from "@/lib/lexware";
import { isServiceError, ServiceError, type ServiceContext } from "@/lib/service";
import { getSettings } from "@/lib/settings";
import { addPeriods, fromLocal, periodOf, periodRange, today, zoneOffsetMinutes, type Period, type PlainDate } from "@/lib/time-zone";
import { clients } from "@/modules/crm/schema";
import { invoiceDateFor } from "./bricks";
import type { BrickKey, InvoiceBrick } from "./constants";
import { LEXWARE_FINAL_STATUSES, lexwareDraftBlocker } from "./lexware-rules";
import { invoiceKits, type InvoiceKit } from "./schema";
import { getKit, markKitInvoiced, NO_LEXWARE_INVOICE } from "./service";

/**
 * Phase 4: an invoice kit becomes a draft in Lexware Office through its API,
 * and the invoice number and payment status come back to the kit.
 *
 * The app only ever creates drafts. Marcel reviews and finalises them in
 * Lexware; the next status check (a button, and the morning and evening
 * cron runs) then marks the kit as invoiced with Lexware's number, which
 * bills and locks its entries, and later records the payment.
 */

export type LexwareDeps = { lexware: LexwareClient | null };

// --- Kit to invoice ---------------------------------------------------------------------

/** Lexware's date format, local midnight in Berlin: "2026-09-01T00:00:00.000+02:00". */
export function lexwareDate(date: PlainDate): string {
  const offset = zoneOffsetMinutes(fromLocal(date, "00:00"));
  const abs = Math.abs(offset);
  const hours = String(Math.floor(abs / 60)).padStart(2, "0");
  const minutes = String(abs % 60).padStart(2, "0");
  return `${date}T00:00:00.000${offset < 0 ? "-" : "+"}${hours}:${minutes}`;
}

/** A decimal as the JSON number Lexware expects: "21.00" → 21, "80.50" → 80.5. */
function amount(value: Decimal): number {
  const hundredths = toHundredths(value);
  return Number(hundredths) / 100;
}

export type DraftSource = {
  contactId: string;
  language: Language;
  period: Period;
  invoiceDate: PlainDate;
  paymentTermDays: number;
  /** The kit's bricks; those of the kit's language are used. */
  bricks: InvoiceBrick[];
  positions: { projectId: string; quantity: Decimal; rate: Decimal | null; vatRatePercent: Decimal }[];
};

/**
 * The kit as a Lexware invoice, field by field as in the plan: the same
 * texts and values the copy buttons give, so a draft and a pasted invoice
 * are identical.
 */
export function invoiceDraft(source: DraftSource): LexwareInvoiceDraft {
  const bricks = source.bricks.filter((b) => b.language === source.language);
  const text = (key: BrickKey, projectId?: string) =>
    bricks.find((b) => b.key === key && (projectId === undefined || b.projectId === projectId))?.text.trim() ?? "";

  const lineItems = source.positions.map((position): LexwareLineItem => {
    if (!position.rate) throw new ServiceError("VALIDATION", "A project has no hourly rate", { details: { reason: "missingRate" } });
    const quantityBrick = bricks.find((b) => b.key === "positionQuantity" && b.projectId === position.projectId);
    const description = text("positionDescription", position.projectId);
    return {
      type: "custom",
      name: text("positionTitle", position.projectId),
      ...(description ? { description } : {}),
      quantity: amount(position.quantity),
      unitName: quantityBrick?.fields?.find((f) => f.key === "unit")?.value ?? "",
      unitPrice: { currency: "EUR", netAmount: amount(position.rate), taxRatePercentage: amount(position.vatRatePercent) },
      discountPercentage: 0,
    };
  });

  const { from, to } = periodRange(source.period);
  const remark = [text("closingText"), ...bricks.filter((b) => b.key === "projectNote").map((b) => b.text.trim()), text("taxNote")]
    .filter(Boolean)
    .join("\n\n");

  return {
    archived: false,
    voucherDate: lexwareDate(source.invoiceDate),
    address: { contactId: source.contactId },
    lineItems,
    totalPrice: { currency: "EUR" },
    taxConditions: { taxType: "net" },
    paymentConditions: { paymentTermLabel: text("paymentTerms"), paymentTermDuration: source.paymentTermDays },
    shippingConditions: { shippingType: "serviceperiod", shippingDate: lexwareDate(from), shippingEndDate: lexwareDate(to) },
    introduction: text("introduction"),
    remark,
    language: source.language,
  };
}

// --- Creating the draft ---------------------------------------------------------------------

export type DraftResult = {
  lexwareInvoiceId: string;
  /** Whether Lexware's totals equal the kit's control totals; null if Lexware did not say. */
  totalsMatch: boolean | null;
};

/** Lexware's totals for an invoice as the kit stores them. */
function lexwareTotals(invoice: LexwareInvoice | null) {
  return {
    lexwareNet: lexwareAmount(invoice?.totalPrice?.totalNetAmount),
    lexwareGross: lexwareAmount(invoice?.totalPrice?.totalGrossAmount),
  };
}

export async function createLexwareDraft(ctx: ServiceContext, kitId: string, deps: LexwareDeps): Promise<DraftResult> {
  const lexware = requireLexware(deps.lexware);
  const kit = await getKit(ctx.db, kitId);
  if (!kit) throw new ServiceError("NOT_FOUND");
  const [client] = await ctx.db.select().from(clients).where(eq(clients.id, kit.clientId));
  if (!client) throw new ServiceError("NOT_FOUND");

  const blocker = lexwareDraftBlocker(kit);
  if (blocker === "invoiced") throw new ServiceError("LOCKED");
  if (blocker) throw new ServiceError("VALIDATION", `No Lexware draft: ${blocker}`, { details: { reason: blocker } });

  const settings = await getSettings(ctx.db);
  const draft = invoiceDraft({
    contactId: client.lexwareContactId!,
    language: kit.language,
    period: kit.period,
    invoiceDate: invoiceDateFor(kit.period, settings["invoicing.invoiceDate"]),
    paymentTermDays: client.paymentTermDays ?? settings["invoicing.paymentTermDays"],
    bricks: kit.bricks,
    positions: kit.positions,
  });

  let created: { id: string };
  try {
    created = await lexware.createInvoice(draft);
  } catch (error) {
    throw lexwareFailure(error);
  }
  // Lexware calculates the totals itself. If they differ from the control totals, the kit says so.
  const invoice = await lexware.getInvoice(created.id).catch(() => null);
  const totals = lexwareTotals(invoice);
  const now = ctx.now();

  await ctx.db.transaction(async (tx) => {
    const [row] = await tx.select().from(invoiceKits).where(eq(invoiceKits.id, kit.id)).for("update");
    if (!row) throw new ServiceError("NOT_FOUND");
    if (row.status === "invoiced" || row.lexwareInvoiceId) throw new ServiceError("CONFLICT", "The kit changed while the draft was created");
    await tx
      .update(invoiceKits)
      .set({
        ...NO_LEXWARE_INVOICE,
        lexwareInvoiceId: created.id,
        lexwareStatus: invoice?.voucherStatus ?? "draft",
        ...totals,
        lexwareCheckedAt: now,
        updatedAt: now,
      })
      .where(eq(invoiceKits.id, kit.id));
    await writeAudit(tx, ctx.actor, {
      action: "lexware_draft",
      entity: "invoice_kit",
      entityId: kit.id,
      payload: {
        lexwareInvoiceId: created.id,
        totals: kit.totals && { net: kit.totals.net, vat: kit.totals.vat, gross: kit.totals.gross },
        lexwareTotals: { net: totals.lexwareNet, gross: totals.lexwareGross },
      },
    });
  });

  return {
    lexwareInvoiceId: created.id,
    totalsMatch: kit.totals && totals.lexwareGross ? totals.lexwareGross === kit.totals.gross && totals.lexwareNet === kit.totals.net : null,
  };
}

// --- Status back from Lexware -----------------------------------------------------------------

export type SyncOutcome = "unchanged" | "updated" | "invoiced" | "unlinked";
export type SyncResult = { outcome: SyncOutcome; status: string | null; invoiceNumber: string | null };

async function loadKitRow(ctx: ServiceContext, kitId: string): Promise<InvoiceKit> {
  if (!z.uuid().safeParse(kitId).success) throw new ServiceError("NOT_FOUND");
  const [kit] = await ctx.db.select().from(invoiceKits).where(eq(invoiceKits.id, kitId));
  if (!kit) throw new ServiceError("NOT_FOUND");
  return kit;
}

function paidAt(payments: LexwarePayments | null, previous: Date | null): Date | null {
  if (!payments) return previous;
  if (!payments.paidDate) return null;
  const date = new Date(payments.paidDate);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Asks Lexware about the kit's invoice and records what changed. A finalised
 * invoice marks the kit as invoiced with Lexware's number; a draft deleted
 * in Lexware frees the kit for a new one.
 */
export async function syncLexwareInvoice(ctx: ServiceContext, kitId: string, deps: LexwareDeps): Promise<SyncResult> {
  const lexware = requireLexware(deps.lexware);
  const kit = await loadKitRow(ctx, kitId);
  if (!kit.lexwareInvoiceId) throw new ServiceError("VALIDATION", "The kit has no Lexware invoice", { details: { reason: "noDraft" } });

  let invoice: LexwareInvoice;
  try {
    invoice = await lexware.getInvoice(kit.lexwareInvoiceId);
  } catch (error) {
    if (error instanceof LexwareError && error.reason === "not_found" && kit.status !== "invoiced") {
      await unlink(ctx, kit, "deleted_in_lexware");
      return { outcome: "unlinked", status: null, invoiceNumber: null };
    }
    throw lexwareFailure(error);
  }

  const finalised = invoice.voucherStatus !== "draft";
  const payments =
    finalised && invoice.voucherStatus !== "voided" ? await lexware.getPayments(kit.lexwareInvoiceId).catch(() => null) : null;
  const values = {
    lexwareStatus: invoice.voucherStatus,
    ...lexwareTotals(invoice),
    lexwareOpenAmount: payments ? lexwareAmount(payments.openAmount) : kit.lexwareOpenAmount,
    lexwarePaidAt: paidAt(payments, kit.lexwarePaidAt),
  };
  const changed =
    values.lexwareStatus !== kit.lexwareStatus ||
    values.lexwareNet !== kit.lexwareNet ||
    values.lexwareGross !== kit.lexwareGross ||
    values.lexwareOpenAmount !== kit.lexwareOpenAmount ||
    values.lexwarePaidAt?.getTime() !== kit.lexwarePaidAt?.getTime();
  const now = ctx.now();

  await ctx.db.transaction(async (tx) => {
    // The check time is bookkeeping and not logged; a change in Lexware is.
    await tx
      .update(invoiceKits)
      .set({ ...values, lexwareCheckedAt: now, ...(changed ? { updatedAt: now } : {}) })
      .where(eq(invoiceKits.id, kit.id));
    if (changed) {
      await writeAudit(tx, ctx.actor, {
        action: "lexware_sync",
        entity: "invoice_kit",
        entityId: kit.id,
        payload: {
          lexwareInvoiceId: kit.lexwareInvoiceId,
          voucherNumber: invoice.voucherNumber ?? null,
          before: {
            status: kit.lexwareStatus,
            net: kit.lexwareNet,
            gross: kit.lexwareGross,
            openAmount: kit.lexwareOpenAmount,
            paidAt: kit.lexwarePaidAt,
          },
          after: {
            status: values.lexwareStatus,
            net: values.lexwareNet,
            gross: values.lexwareGross,
            openAmount: values.lexwareOpenAmount,
            paidAt: values.lexwarePaidAt,
          },
        },
      });
    }
  });

  const invoiceNumber = invoice.voucherNumber?.trim() || null;
  if (finalised && invoice.voucherStatus !== "voided" && kit.status !== "invoiced" && invoiceNumber) {
    await markKitInvoiced(ctx, kit.id, invoiceNumber, { source: "lexware" });
    return { outcome: "invoiced", status: invoice.voucherStatus, invoiceNumber };
  }
  return { outcome: changed ? "updated" : "unchanged", status: invoice.voucherStatus, invoiceNumber };
}

async function unlink(ctx: ServiceContext, kit: InvoiceKit, reason: "deleted_in_lexware" | "by_hand"): Promise<void> {
  const now = ctx.now();
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(invoiceKits)
      .set({ ...NO_LEXWARE_INVOICE, updatedAt: now })
      .where(eq(invoiceKits.id, kit.id));
    await writeAudit(tx, ctx.actor, {
      action: "lexware_unlink",
      entity: "invoice_kit",
      entityId: kit.id,
      payload: { lexwareInvoiceId: kit.lexwareInvoiceId, status: kit.lexwareStatus, reason },
    });
  });
}

/**
 * Forgets the kit's Lexware draft, for example after it was created too
 * early, so a new one can be created. The draft itself stays in Lexware
 * until it is deleted there. Finalised invoices cannot be unlinked.
 */
export async function unlinkLexwareDraft(ctx: ServiceContext, kitId: string): Promise<void> {
  const kit = await loadKitRow(ctx, kitId);
  if (!kit.lexwareInvoiceId) return;
  if (kit.status === "invoiced" || (kit.lexwareStatus && kit.lexwareStatus !== "draft")) throw new ServiceError("LOCKED");
  await unlink(ctx, kit, "by_hand");
}

export type SyncAllResult =
  | { status: "not_configured" }
  | {
      status: "done";
      checked: number;
      invoiced: string[];
      updated: number;
      unlinked: number;
      failed: { kitId: string; error: string }[];
      /** Set when an outage ended the run early; the next run starts with the kits left over. */
      stopped?: OutageReason;
    };

/** Failures that would hit every request alike, so checking more kits only waits for more timeouts. */
const OUTAGES = ["unauthorized", "unavailable", "rate_limited"] as const satisfies readonly LexwareErrorReason[];
type OutageReason = (typeof OUTAGES)[number];

function outageReason(error: unknown): OutageReason | null {
  if (!isServiceError(error) || error.code !== "LEXWARE_FAILED") return null;
  const reason = error.details?.reason;
  return OUTAGES.find((outage) => outage === reason) ?? null;
}

/**
 * For the cron runs: every kit whose Lexware invoice can still change, from
 * the last 13 months, the longest unchecked first. A failure for one invoice
 * is reported and the run goes on; an outage ends it.
 */
export async function syncLexwareKits(ctx: ServiceContext, deps: LexwareDeps, { limit = 25 } = {}): Promise<SyncAllResult> {
  if (!deps.lexware) return { status: "not_configured" };
  const since = addPeriods(periodOf(today(ctx.now())), -13);
  const kits = await ctx.db
    .select({ id: invoiceKits.id })
    .from(invoiceKits)
    .where(
      and(
        isNotNull(invoiceKits.lexwareInvoiceId),
        gte(invoiceKits.period, since),
        or(
          isNull(invoiceKits.lexwareStatus),
          notInArray(invoiceKits.lexwareStatus, [...LEXWARE_FINAL_STATUSES]),
          // Paid in Lexware but not yet marked here: marking it failed last time.
          and(ne(invoiceKits.status, "invoiced"), inArray(invoiceKits.lexwareStatus, ["paid", "paidoff"])),
        ),
      ),
    )
    .orderBy(sql`${invoiceKits.lexwareCheckedAt} asc nulls first`, asc(invoiceKits.period))
    .limit(limit);

  const result: Extract<SyncAllResult, { status: "done" }> = { status: "done", checked: 0, invoiced: [], updated: 0, unlinked: 0, failed: [] };
  for (const { id } of kits) {
    try {
      const synced = await syncLexwareInvoice(ctx, id, deps);
      result.checked += 1;
      if (synced.outcome === "invoiced" && synced.invoiceNumber) result.invoiced.push(synced.invoiceNumber);
      if (synced.outcome === "updated") result.updated += 1;
      if (synced.outcome === "unlinked") result.unlinked += 1;
    } catch (error) {
      console.error(`Lexware sync of kit ${id} failed`, error);
      result.failed.push({ kitId: id, error: error instanceof Error ? error.message : String(error) });
      const outage = outageReason(error);
      if (outage) {
        result.stopped = outage;
        break;
      }
    }
  }
  return result;
}
