import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testContext, testDb, truncateAll } from "@tests/db";
import {
  LexwareError,
  type LexwareClient,
  type LexwareInvoice,
  type LexwareInvoiceDraft,
  type LexwarePayments,
} from "@/lib/lexware";
import { isServiceError, type ServiceContext } from "@/lib/service";
import { clients } from "@/modules/crm/schema";
import { createClient, createProject, updateClient } from "@/modules/crm/service";
import { timeEntries } from "@/modules/time/schema";
import { createEntry } from "@/modules/time/service";
import { createLexwareDraft, lexwareDate, syncLexwareInvoice, syncLexwareKits, unlinkLexwareDraft } from "./lexware";
import { lexwareDraftBlocker, lexwareInvoiceUrl } from "./lexware-rules";
import { invoiceKits } from "./schema";
import { generateKit, getKit } from "./service";

beforeEach(truncateAll);

/** Lexware in memory: drafts are kept, invoices can be finalised, paid or deleted by the test. */
function fakeLexware() {
  const drafts: LexwareInvoiceDraft[] = [];
  const invoices = new Map<string, LexwareInvoice>();
  const payments = new Map<string, LexwarePayments>();
  let refuse: LexwareError | null = null;
  const client: LexwareClient = {
    profile: async () => ({ companyName: "Marcel Kück" }),
    findContacts: async () => [],
    getContact: async () => {
      throw new LexwareError("not_found", "Lexware answered 404", { status: 404 });
    },
    async createInvoice(draft) {
      if (refuse) throw refuse;
      drafts.push(draft);
      const id = `inv-${drafts.length}`;
      invoices.set(id, { id, voucherStatus: "draft", voucherNumber: null, totalPrice: { totalNetAmount: 1680, totalGrossAmount: 1999.2 } });
      return { id };
    },
    async getInvoice(id) {
      const invoice = invoices.get(id);
      if (!invoice) throw new LexwareError("not_found", "Lexware answered 404 to GET /v1/invoices", { status: 404 });
      return invoice;
    },
    async getPayments(id) {
      return payments.get(id) ?? { openAmount: 1999.2, paymentStatus: "openRevenue", voucherStatus: invoices.get(id)?.voucherStatus };
    },
  };
  return {
    client,
    drafts,
    invoices,
    payments,
    refuseWith(error: LexwareError) {
      refuse = error;
    },
  };
}

/** RE0005: August 2026, 21 hours at 80 € for 4motionsports, linked to its Lexware contact. */
async function seedKit(ctx: ServiceContext, { linked = true, taxCase = "domestic" as const } = {}) {
  const motion = await createClient(ctx, {
    name: "4motionsports GmbH",
    customerNumber: "10002",
    invoiceLanguage: "de",
    taxCase,
    color: "#5b7bd5",
    defaultHourlyRate: "80",
  });
  if (linked) await testDb().update(clients).set({ lexwareContactId: "contact-4motion" }).where(eq(clients.id, motion.id));
  const project = await createProject(ctx, {
    clientId: motion.id,
    name: "KI-Chatbot",
    status: "active",
    billableDefault: true,
    invoiceTitleDe: "Weiterentwicklung KI-Chatbot- und RAG-System",
    scopeNoteDe: "Weiterentwicklung und Erweiterung des integrierten KI-Chatbot- und RAG-Systems",
    scopeNoteEn: "Further development of the integrated AI chatbot and RAG system",
    closingNoteDe: "Die Leistungen betreffen die Erweiterung des mit Rechnung RE0002 abgeschlossenen Projekts.",
  });
  for (const date of ["2026-08-03", "2026-08-10", "2026-08-17"]) {
    await createEntry(ctx, { date, duration: "7:00", description: "Produktsuche", projectId: project.id });
  }
  const { kitId } = await generateKit(ctx, motion.id, "2026-08", { writer: null });
  return { motion, project, kitId };
}

const ctxAt = (iso: string) => testContext(new Date(iso));

async function kitRow(kitId: string) {
  const [row] = await testDb().select().from(invoiceKits).where(eq(invoiceKits.id, kitId));
  return row!;
}

describe("Lexware draft from a kit", () => {
  it("sends RE0005 field by field as in the plan and keeps the draft's id", async () => {
    const ctx = ctxAt("2026-09-01T08:00:00Z");
    const { kitId } = await seedKit(ctx);
    const lexware = fakeLexware();

    const result = await createLexwareDraft(ctx, kitId, { lexware: lexware.client });
    expect(result).toEqual({ lexwareInvoiceId: "inv-1", totalsMatch: true });
    expect(lexware.drafts).toEqual([
      {
        archived: false,
        voucherDate: "2026-09-01T00:00:00.000+02:00",
        address: { contactId: "contact-4motion" },
        lineItems: [
          {
            type: "custom",
            name: "Weiterentwicklung KI-Chatbot- und RAG-System",
            description: "Weiterentwicklung und Erweiterung des integrierten KI-Chatbot- und RAG-Systems",
            quantity: 21,
            unitName: "Stunde",
            unitPrice: { currency: "EUR", netAmount: 80, taxRatePercentage: 19 },
            discountPercentage: 0,
          },
        ],
        totalPrice: { currency: "EUR" },
        taxConditions: { taxType: "net" },
        paymentConditions: { paymentTermLabel: "Zahlbar innerhalb von 14 Tagen ohne Abzug.", paymentTermDuration: 14 },
        shippingConditions: {
          shippingType: "serviceperiod",
          shippingDate: "2026-08-01T00:00:00.000+02:00",
          shippingEndDate: "2026-08-31T00:00:00.000+02:00",
        },
        introduction:
          "Vielen Dank für die vertrauensvolle Zusammenarbeit. Für meine im August 2026 erbrachten Leistungen stelle ich Ihnen folgende Positionen in Rechnung:",
        remark:
          "Bitte überweisen Sie den Rechnungsbetrag bis zum 15.09.2026 auf das unten genannte Konto. Bei Rückfragen zur Rechnung melden Sie sich gerne jederzeit.\n\n" +
          "Die Leistungen betreffen die Erweiterung des mit Rechnung RE0002 abgeschlossenen Projekts.",
        language: "de",
      },
    ]);

    const row = await kitRow(kitId);
    expect(row).toMatchObject({
      lexwareInvoiceId: "inv-1",
      lexwareStatus: "draft",
      lexwareNet: "1680.00",
      lexwareGross: "1999.20",
      status: "ready",
      invoiceNumber: null,
    });
    expect(row.lexwareCheckedAt?.toISOString()).toBe("2026-09-01T08:00:00.000Z");
    const audit = (await auditRows()).filter((r) => r.action === "lexware_draft");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entity: "invoice_kit", entityId: kitId, payload: { lexwareInvoiceId: "inv-1" } });

    // The kit now links to the draft instead of offering a second one.
    const view = await getKit(testDb(), kitId);
    expect(view?.lexware).toMatchObject({ invoiceId: "inv-1", status: "draft", gross: "1999.20" });
    expect(lexwareDraftBlocker(view!)).toBe("exists");
    await expect(createLexwareDraft(ctx, kitId, { lexware: lexware.client })).rejects.toMatchObject({
      code: "VALIDATION",
      details: { reason: "exists" },
    });
    expect(lexware.drafts).toHaveLength(1);
  });

  it("uses winter time in the dates and English texts for an English kit", async () => {
    expect(lexwareDate("2026-12-01")).toBe("2026-12-01T00:00:00.000+01:00");
    expect(lexwareDate("2026-03-29")).toBe("2026-03-29T00:00:00.000+01:00");
    expect(lexwareDate("2026-03-30")).toBe("2026-03-30T00:00:00.000+02:00");

    const ctx = ctxAt("2026-09-01T08:00:00Z");
    const { motion, kitId } = await seedKit(ctx);
    await updateClient(ctx, motion.id, {
      name: motion.name,
      customerNumber: "10002",
      invoiceLanguage: "en",
      taxCase: "domestic",
      color: motion.color,
      defaultHourlyRate: "80",
      paymentTermDays: "30",
    });
    await testDb().update(invoiceKits).set({ language: "en" }).where(eq(invoiceKits.id, kitId));
    const lexware = fakeLexware();
    await createLexwareDraft(ctx, kitId, { lexware: lexware.client });
    expect(lexware.drafts[0]).toMatchObject({
      language: "en",
      paymentConditions: { paymentTermLabel: "Payable within 30 days without deduction.", paymentTermDuration: 30 },
      lineItems: [{ name: "KI-Chatbot", description: "Further development of the integrated AI chatbot and RAG system", unitName: "hour" }],
    });
  });

  it("refuses kits Lexware should not get yet, and passes Lexware's refusal on", async () => {
    const ctx = ctxAt("2026-09-01T08:00:00Z");
    const lexware = fakeLexware();
    await expect(createLexwareDraft(ctx, "4f9d6a9e-0000-4000-8000-000000000000", { lexware: null })).rejects.toMatchObject({
      code: "LEXWARE_NOT_CONFIGURED",
    });

    const unlinked = await seedKit(ctx, { linked: false });
    await expect(createLexwareDraft(ctx, unlinked.kitId, { lexware: lexware.client })).rejects.toMatchObject({
      code: "VALIDATION",
      details: { reason: "noContact" },
    });

    // A stale kit needs a fresh look first.
    await testDb().update(clients).set({ lexwareContactId: "contact-4motion" }).where(eq(clients.id, unlinked.motion.id));
    await testDb().update(invoiceKits).set({ stale: true, status: "draft" }).where(eq(invoiceKits.id, unlinked.kitId));
    await expect(createLexwareDraft(ctx, unlinked.kitId, { lexware: lexware.client })).rejects.toMatchObject({
      details: { reason: "notReady" },
    });
    await testDb().update(invoiceKits).set({ stale: false, status: "ready" }).where(eq(invoiceKits.id, unlinked.kitId));

    lexware.refuseWith(new LexwareError("rejected", "Lexware answered 406 to POST /v1/invoices: contact not found", { status: 406 }));
    const error = await createLexwareDraft(ctx, unlinked.kitId, { lexware: lexware.client }).catch((e: unknown) => e);
    expect(isServiceError(error) && error.code).toBe("LEXWARE_FAILED");
    expect(error).toMatchObject({ details: { reason: "rejected", message: "Lexware answered 406 to POST /v1/invoices: contact not found" } });
    expect((await kitRow(unlinked.kitId)).lexwareInvoiceId).toBeNull();
    expect(lexware.drafts).toHaveLength(0);

    await truncateAll();
    const foreign = await seedKit(ctx, { taxCase: "eu_reverse_charge" as never });
    await expect(createLexwareDraft(ctx, foreign.kitId, { lexware: lexware.client })).rejects.toMatchObject({
      details: { reason: "taxCase" },
    });
  });
});

describe("Lexware status back to the kit", () => {
  it("marks the kit invoiced with Lexware's number once finalised, then records the payment", async () => {
    const ctx = ctxAt("2026-09-01T08:00:00Z");
    const { kitId } = await seedKit(ctx);
    const lexware = fakeLexware();
    await createLexwareDraft(ctx, kitId, { lexware: lexware.client });
    const before = (await auditRows()).length;

    // Still a draft: nothing to record, nothing logged.
    expect(await syncLexwareInvoice(ctxAt("2026-09-01T09:00:00Z"), kitId, { lexware: lexware.client })).toEqual({
      outcome: "unchanged",
      status: "draft",
      invoiceNumber: null,
    });
    expect((await auditRows()).length).toBe(before);
    expect((await kitRow(kitId)).lexwareCheckedAt?.toISOString()).toBe("2026-09-01T09:00:00.000Z");

    // Finalised in Lexware as RE0006.
    lexware.invoices.set("inv-1", { ...lexware.invoices.get("inv-1")!, voucherStatus: "open", voucherNumber: "RE0006" });
    expect(await syncLexwareInvoice(ctxAt("2026-09-02T05:00:00Z"), kitId, { lexware: lexware.client })).toEqual({
      outcome: "invoiced",
      status: "open",
      invoiceNumber: "RE0006",
    });
    const invoiced = await kitRow(kitId);
    expect(invoiced).toMatchObject({ status: "invoiced", invoiceNumber: "RE0006", lexwareStatus: "open", lexwareOpenAmount: "1999.20" });
    const entries = await testDb().select().from(timeEntries);
    expect(entries.every((e) => e.billed && e.locked && e.invoiceKitId === kitId)).toBe(true);
    const actions = (await auditRows()).slice(before).map((r) => [r.action, r.payload && (r.payload as Record<string, unknown>).source]);
    expect(actions).toEqual([
      ["lexware_sync", undefined],
      ["invoice", "lexware"],
    ]);

    // Paid in full.
    lexware.invoices.set("inv-1", { ...lexware.invoices.get("inv-1")!, voucherStatus: "paid" });
    lexware.payments.set("inv-1", { openAmount: 0, paymentStatus: "balanced", voucherStatus: "paid", paidDate: "2026-09-12T00:00:00.000+02:00" });
    expect(await syncLexwareInvoice(ctxAt("2026-09-14T05:00:00Z"), kitId, { lexware: lexware.client })).toMatchObject({
      outcome: "updated",
      status: "paid",
    });
    const paid = await kitRow(kitId);
    expect(paid).toMatchObject({ lexwareStatus: "paid", lexwareOpenAmount: "0.00" });
    expect(paid.lexwarePaidAt?.toISOString()).toBe("2026-09-11T22:00:00.000Z");

    // Paid is final: the cron run leaves it alone.
    expect(await syncLexwareKits(ctxAt("2026-09-15T05:00:00Z"), { lexware: lexware.client })).toEqual({
      status: "done",
      checked: 0,
      invoiced: [],
      updated: 0,
      unlinked: 0,
      failed: [],
    });
  });

  it("frees the kit when its draft was deleted in Lexware, and unlinks a draft by hand", async () => {
    const ctx = ctxAt("2026-09-01T08:00:00Z");
    const { kitId } = await seedKit(ctx);
    const lexware = fakeLexware();
    await createLexwareDraft(ctx, kitId, { lexware: lexware.client });
    lexware.invoices.delete("inv-1");
    expect(await syncLexwareInvoice(ctx, kitId, { lexware: lexware.client })).toMatchObject({ outcome: "unlinked" });
    expect(await kitRow(kitId)).toMatchObject({ lexwareInvoiceId: null, lexwareStatus: null, lexwareGross: null });
    expect((await auditRows()).at(-1)).toMatchObject({ action: "lexware_unlink", payload: { lexwareInvoiceId: "inv-1", reason: "deleted_in_lexware" } });

    await createLexwareDraft(ctx, kitId, { lexware: lexware.client });
    await unlinkLexwareDraft(ctx, kitId);
    expect((await kitRow(kitId)).lexwareInvoiceId).toBeNull();
    expect((await auditRows()).at(-1)).toMatchObject({ action: "lexware_unlink", payload: { lexwareInvoiceId: "inv-2", reason: "by_hand" } });

    // A finalised invoice stays linked.
    await createLexwareDraft(ctx, kitId, { lexware: lexware.client });
    lexware.invoices.set("inv-3", { ...lexware.invoices.get("inv-3")!, voucherStatus: "open", voucherNumber: "RE0007" });
    await syncLexwareInvoice(ctx, kitId, { lexware: lexware.client });
    await expect(unlinkLexwareDraft(ctx, kitId)).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("checks every open Lexware invoice in the cron run, goes on after a refusal and stops at an outage", async () => {
    const ctx = ctxAt("2026-09-01T08:00:00Z");
    expect(await syncLexwareKits(ctx, { lexware: null })).toEqual({ status: "not_configured" });

    const { motion, project, kitId } = await seedKit(ctx);
    await createEntry(ctx, { date: "2026-07-06", duration: "4:00", description: "Produktsuche", projectId: project.id });
    const { kitId: julyKitId } = await generateKit(ctx, motion.id, "2026-07", { writer: null });
    const lexware = fakeLexware();
    await createLexwareDraft(ctx, kitId, { lexware: lexware.client });
    await createLexwareDraft(ctx, julyKitId, { lexware: lexware.client });
    lexware.invoices.set("inv-1", { ...lexware.invoices.get("inv-1")!, voucherStatus: "open", voucherNumber: "RE0006" });
    expect(await syncLexwareKits(ctxAt("2026-09-02T05:00:00Z"), { lexware: lexware.client })).toEqual({
      status: "done",
      checked: 2,
      invoiced: ["RE0006"],
      updated: 0,
      unlinked: 0,
      failed: [],
    });

    // Open invoices and drafts are checked again. A refusal for one invoice is reported and the run goes on.
    const asked: string[] = [];
    const refusing: LexwareClient = {
      ...lexware.client,
      getInvoice: async (id) => {
        asked.push(id);
        throw new LexwareError("rejected", `Lexware answered 400 to GET /v1/invoices/${id}`, { status: 400 });
      },
    };
    expect(await syncLexwareKits(ctxAt("2026-09-02T17:00:00Z"), { lexware: refusing })).toMatchObject({
      checked: 0,
      failed: [{ kitId: julyKitId }, { kitId }],
    });
    expect(asked).toEqual(["inv-2", "inv-1"]);

    // An outage ends the run at the first kit; the next run tries again.
    asked.length = 0;
    const down: LexwareClient = {
      ...lexware.client,
      getInvoice: async (id) => {
        asked.push(id);
        throw new LexwareError("unavailable", "Lexware did not answer GET /v1/invoices: fetch failed");
      },
    };
    const outage = await syncLexwareKits(ctxAt("2026-09-02T18:00:00Z"), { lexware: down });
    expect(outage).toMatchObject({
      checked: 0,
      failed: [{ error: "Lexware did not answer GET /v1/invoices: fetch failed" }],
      stopped: "unavailable",
    });
    expect(asked).toHaveLength(1);
  });

  it("links drafts for editing and finalised invoices for viewing", () => {
    expect(lexwareInvoiceUrl("https://app.lexware.de", "inv 1", "draft")).toBe("https://app.lexware.de/permalink/invoices/edit/inv%201");
    expect(lexwareInvoiceUrl("https://app.lexware.de", "inv-1", "open")).toBe("https://app.lexware.de/permalink/invoices/view/inv-1");
  });
});
