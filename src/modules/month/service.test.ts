import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, movableClock, testContext, testDb, truncateAll } from "@tests/db";
import { AiError } from "@/lib/ai";
import type { ServiceContext } from "@/lib/service";
import { updateSetting } from "@/lib/settings";
import { createClient, createContact, createProject, updateClient } from "@/modules/crm/service";
import { timeEntries } from "@/modules/time/schema";
import { createEntry, deleteEntry, startTimer, stopTimer, updateEntry } from "@/modules/time/service";
import { findBrick } from "./bricks";
import type { DescriptionInput, DescriptionResult } from "./describe";
import { invoiceKits, monthReports } from "./schema";
import {
  deleteKit,
  generateKit,
  generateMissingKits,
  getKit,
  getMonth,
  issueCount,
  listClientKits,
  listMonths,
  markKitInvoiced,
  resetBrick,
  setKitLanguage,
  unlockKit,
  updateBrick,
  writeProjectDescription,
  type DescriptionWriter,
} from "./service";

beforeEach(truncateAll);

const at = (iso: string) => new Date(iso);
const AFTER_AUGUST = at("2026-09-01T05:00:00Z");

/** A writer that records its calls and answers with fixed focus areas. */
function fakeWriter(result: DescriptionResult | Error = { de: ["Konzeption der Produktsuche"], en: ["Design of the product search"] }) {
  const calls: DescriptionInput[] = [];
  const writer: DescriptionWriter = async (input) => {
    calls.push(input);
    if (result instanceof Error) throw result;
    return result;
  };
  return { writer, calls };
}

async function seed(ctx: ServiceContext) {
  const motion = await createClient(ctx, {
    name: "4motionsports GmbH",
    customerNumber: "10002",
    invoiceLanguage: "de",
    taxCase: "domestic",
    color: "#5b7bd5",
    defaultHourlyRate: "80",
  });
  await createContact(ctx, motion.id, { name: "Lucas Brunner", salutation: "mr", isBillingContact: true });
  const chatbot = await createProject(ctx, {
    clientId: motion.id,
    name: "KI-Chatbot- und RAG-System",
    status: "active",
    billableDefault: true,
    invoiceTitleDe: "Weiterentwicklung KI-Chatbot- und RAG-System",
    invoiceTitleEn: "Further development of the AI chatbot and RAG system",
    scopeNoteDe: "Weiterentwicklung des KI-Chatbots",
    scopeNoteEn: "Further development of the AI chatbot",
  });
  const acme = await createClient(ctx, {
    name: "ACME BV",
    invoiceLanguage: "en",
    taxCase: "eu_reverse_charge",
    color: "#ff3b3b",
    defaultHourlyRate: "95",
    roundingRule: "up_60",
  });
  const shop = await createProject(ctx, { clientId: acme.id, name: "Shop", status: "active", billableDefault: true });
  const internal = await createClient(ctx, { name: "MDK intern", invoiceLanguage: "de", taxCase: "domestic", color: "#7d8597" });
  const admin = await createProject(ctx, { clientId: internal.id, name: "Verwaltung", status: "active", billableDefault: false });
  return { motion, chatbot, acme, shop, internal, admin };
}

/** August 2026: 20:50 h on the chatbot (billed 21 h), 1:10 h for ACME (billed 2 h), admin and loose time. */
async function seedAugust(ctx: ServiceContext) {
  const s = await seed(ctx);
  await createEntry(ctx, { date: "2026-08-03", duration: "7:00", description: "Produktsuche", projectId: s.chatbot.id });
  await createEntry(ctx, { date: "2026-08-10", duration: "7:00", description: "Produktsuche", projectId: s.chatbot.id });
  await createEntry(ctx, { date: "2026-08-31", start: "18:00", end: "00:50", description: "Shopify-Anbindung", projectId: s.chatbot.id });
  await createEntry(ctx, { date: "2026-08-12", duration: "1:10", description: "Checkout", projectId: s.shop.id });
  await createEntry(ctx, { date: "2026-08-14", duration: "2:00", description: "Buchhaltung", projectId: s.admin.id });
  await createEntry(ctx, { date: "2026-08-20", duration: "0:30", description: "" });
  // Belongs to September: the month of the local start date counts.
  await createEntry(ctx, { date: "2026-09-01", duration: "3:00", description: "Produktsuche", projectId: s.chatbot.id });
  return s;
}

describe("hours summary", () => {
  it("rounds once per project and month and totals like Lexware", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { summary } = await getMonth(testDb(), "2026-08");

    expect(summary.clients.map((c) => c.clientName)).toEqual(["4motionsports GmbH", "ACME BV"]);
    const motion = summary.clients[0]!;
    expect(motion.positions).toHaveLength(1);
    expect(motion.positions[0]).toMatchObject({ trackedMinutes: 1250, billedMinutes: 1260, quantity: "21.00", rate: "80.00", net: "1680.00" });
    expect(motion.positions[0]!.entries).toHaveLength(3);
    expect(motion.totals).toMatchObject({ net: "1680.00", vat: "319.20", gross: "1999.20" });

    const acme = summary.clients[1]!;
    expect(acme).toMatchObject({ roundingRule: "up_60", vatRatePercent: "0", billedMinutes: 120 });
    expect(acme.totals).toMatchObject({ net: "190.00", vat: "0.00", gross: "190.00" });

    expect(summary.nonBillable).toEqual([
      expect.objectContaining({ projectId: s.admin.id, clientName: "MDK intern", minutes: 120, entries: 1 }),
      expect.objectContaining({ projectId: null, minutes: 30, entries: 1 }),
    ]);
    expect(summary.totals).toEqual({
      trackedMinutes: 1320,
      billedMinutes: 1380,
      nonBillableMinutes: 150,
      net: "1870.00",
      vat: "319.20",
      gross: "2189.20",
      complete: true,
    });
  });

  it("lists the checks with what needs fixing", async () => {
    const clock = movableClock(AFTER_AUGUST);
    const ctx = testContext(clock.now);
    const s = await seedAugust(ctx);
    await createEntry(ctx, { date: "2026-08-31", start: "20:00", end: "21:00", description: "Doppelt", projectId: s.chatbot.id });
    const noRate = await createClient(ctx, { name: "Kürschners", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
    const pilot = await createProject(ctx, { clientId: noRate.id, name: "Pilot", status: "active", billableDefault: true });
    await createEntry(ctx, { date: "2026-08-05", duration: "1:00", description: "Workshop", projectId: pilot.id });

    const { checks, summary } = await getMonth(testDb(), "2026-08");
    expect(checks.runningTimer).toBeNull();
    expect(checks.noProject).toHaveLength(1);
    expect(checks.noDescription.map((e) => e.minutes)).toEqual([30]);
    expect(checks.overlaps.map((e) => e.description).toSorted()).toEqual(["Doppelt", "Shopify-Anbindung"]);
    expect(checks.missingRate).toEqual([{ projectId: pilot.id, projectName: "Pilot", clientId: noRate.id, clientName: "Kürschners" }]);
    expect(issueCount(checks)).toBe(5);
    expect(summary.totals.complete).toBe(false);
    expect(summary.clients.find((c) => c.clientId === noRate.id)!.totals).toBeNull();
  });
});

describe("invoice kit", () => {
  it("is generated with AI descriptions and the texts of the form", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { writer, calls } = fakeWriter();
    const result = await generateKit(ctx, s.motion.id, "2026-08", { writer });
    expect(result).toMatchObject({ created: true, ai: { written: 1, failed: 0 } });

    // The writer gets the month's entries of the project, grouped later by the prompt.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ period: "2026-08", projectTitle: "Weiterentwicklung KI-Chatbot- und RAG-System" });
    expect(calls[0]!.entries.map((e) => e.minutes)).toEqual([420, 420, 410]);
    expect(calls[0]!.styleReference).toBe("Weiterentwicklung des KI-Chatbots");

    const kit = (await getKit(testDb(), result.kitId))!;
    expect(kit).toMatchObject({ status: "ready", language: "de", stale: false, totals: { net: "1680.00", vat: "319.20", gross: "1999.20" } });
    const description = findBrick(kit.bricks, { key: "positionDescription", language: "de", projectId: s.chatbot.id })!;
    expect(description).toMatchObject({ source: "ai", focus: ["Konzeption der Produktsuche"] });
    expect(description.text).toBe("Leistungen im August 2026: Konzeption der Produktsuche. Abrechnung nach Aufwand gemäß Zeiterfassung.");
    expect(findBrick(kit.bricks, { key: "emailBody", language: "de" })!.text).toMatch(/^Sehr geehrter Herr Brunner,/);

    const [stored] = await testDb().select().from(invoiceKits);
    expect(stored).toMatchObject({ totalNet: "1680.00", totalVat: "319.20", totalGross: "1999.20", generatedAt: AFTER_AUGUST });
    const [report] = await testDb().select().from(monthReports);
    expect(report).toMatchObject({ period: "2026-08", status: "open", generatedAt: AFTER_AUGUST });
    expect((await auditRows()).at(-1)).toMatchObject({ action: "create", entity: "invoice_kit", entityId: result.kitId });
  });

  it("is still created when the AI fails, with the scope note in place", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const failing = fakeWriter(new AiError("unavailable", "overloaded"));
    const result = await generateKit(ctx, s.motion.id, "2026-08", { writer: failing.writer });
    expect(result.ai).toEqual({ written: 0, failed: 1, skipped: undefined, reasons: ["unavailable"] });
    const kit = (await getKit(testDb(), result.kitId))!;
    expect(findBrick(kit.bricks, { key: "positionDescription", language: "de", projectId: s.chatbot.id })).toMatchObject({
      source: "fixed",
      text: "Weiterentwicklung des KI-Chatbots",
    });

    // Without a configured model or with the setting off, no call is made.
    await expect(generateKit(ctx, s.acme.id, "2026-08", { writer: null })).resolves.toMatchObject({ ai: { skipped: "not_configured" } });
    await updateSetting(ctx, "ai.autoGenerate", false);
    const unused = fakeWriter();
    await expect(generateKit(ctx, s.motion.id, "2026-08", { writer: unused.writer })).resolves.toMatchObject({
      created: false,
      ai: { skipped: "disabled" },
    });
    expect(unused.calls).toHaveLength(0);
  });

  it("writes a description on request and reports why it cannot", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { kitId } = await generateKit(ctx, s.motion.id, "2026-08", { writer: null });
    await expect(writeProjectDescription(ctx, kitId, s.chatbot.id, { writer: null })).rejects.toMatchObject({ code: "AI_NOT_CONFIGURED" });
    await expect(
      writeProjectDescription(ctx, kitId, s.chatbot.id, { writer: fakeWriter(new AiError("refused", "no")).writer }),
    ).rejects.toMatchObject({ code: "AI_FAILED" });
    await writeProjectDescription(ctx, kitId, s.chatbot.id, { writer: fakeWriter().writer });
    const kit = (await getKit(testDb(), kitId))!;
    expect(findBrick(kit.bricks, { key: "positionDescription", language: "en", projectId: s.chatbot.id })!.text).toBe(
      "Services in August 2026: Design of the product search. Billed by time spent according to time records.",
    );
    expect((await auditRows()).at(-1)).toMatchObject({ action: "write_description", entityId: kitId });
  });

  it("refuses months without billable hours and projects without a rate", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    await expect(generateKit(ctx, s.internal.id, "2026-08")).rejects.toMatchObject({ code: "VALIDATION", details: { reason: "noBillableHours" } });
    await expect(generateKit(ctx, s.motion.id, "2026-13")).rejects.toMatchObject({ code: "VALIDATION" });
    await updateClient(ctx, s.motion.id, { name: "4motionsports GmbH", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
    await expect(generateKit(ctx, s.motion.id, "2026-08")).rejects.toMatchObject({ code: "VALIDATION", details: { reason: "missingRate" } });
  });

  it("keeps edits through regeneration until they are reset", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const first = fakeWriter();
    const { kitId } = await generateKit(ctx, s.motion.id, "2026-08", { writer: first.writer });
    const ref = { key: "positionDescription", language: "de", projectId: s.chatbot.id } as const;

    await updateBrick(ctx, kitId, ref, "  Eigene Beschreibung.  ");
    await updateBrick(ctx, kitId, { key: "introduction", language: "de" }, "Hallo.");
    await expect(updateBrick(ctx, kitId, { key: "controlTotals", language: "de" }, "1")).rejects.toMatchObject({ code: "VALIDATION" });

    // Regenerating writes the English description anew and leaves the edited German one.
    const second = fakeWriter({ de: ["Neu"], en: ["New"] });
    await generateKit(ctx, s.motion.id, "2026-08", { writer: second.writer });
    expect(second.calls).toHaveLength(1);
    let kit = (await getKit(testDb(), kitId))!;
    expect(findBrick(kit.bricks, ref)).toMatchObject({ text: "Eigene Beschreibung.", source: "edited", locked: true });
    expect(findBrick(kit.bricks, { ...ref, language: "en" })!.text).toContain("New");
    expect(findBrick(kit.bricks, { key: "introduction", language: "de" })!.text).toBe("Hallo.");

    // An edit of the English text too: nothing left for the AI.
    await updateBrick(ctx, kitId, { ...ref, language: "en" }, "Own text.");
    const third = fakeWriter();
    await generateKit(ctx, s.motion.id, "2026-08", { writer: third.writer });
    expect(third.calls).toHaveLength(0);

    await resetBrick(ctx, kitId, ref);
    kit = (await getKit(testDb(), kitId))!;
    expect(findBrick(kit.bricks, ref)).toMatchObject({
      source: "ai",
      locked: false,
      text: "Leistungen im August 2026: Konzeption der Produktsuche. Abrechnung nach Aufwand gemäß Zeiterfassung.",
    });
    expect((await auditRows()).filter((r) => r.entity === "invoice_kit").map((r) => r.action)).toEqual([
      "create",
      "edit_brick",
      "edit_brick",
      "regenerate",
      "edit_brick",
      "regenerate",
      "reset_brick",
    ]);
  });

  it("switches its language", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { kitId } = await generateKit(ctx, s.acme.id, "2026-08", { writer: null });
    expect((await getKit(testDb(), kitId))!.language).toBe("en");
    await setKitLanguage(ctx, kitId, "de");
    expect((await getKit(testDb(), kitId))!.language).toBe("de");
    await expect(setKitLanguage(ctx, kitId, "fr")).rejects.toThrow();
  });

  it("goes stale when entries change and follows them in its computed bricks", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { kitId } = await generateKit(ctx, s.motion.id, "2026-08", { writer: fakeWriter().writer });
    const entry = await createEntry(ctx, { date: "2026-08-25", duration: "1:00", description: "Nachtrag", projectId: s.chatbot.id });

    let kit = (await getKit(testDb(), kitId))!;
    expect(kit).toMatchObject({ stale: true, status: "draft", totals: { net: "1760.00" } });
    expect(findBrick(kit.bricks, { key: "positionQuantity", language: "de", projectId: s.chatbot.id })!.text).toBe("22 · Stunde · 80,00 · 19 %");
    // The AI text stays until regenerated.
    expect(findBrick(kit.bricks, { key: "positionDescription", language: "de", projectId: s.chatbot.id })!.source).toBe("ai");

    await generateKit(ctx, s.motion.id, "2026-08", { writer: fakeWriter().writer });
    expect((await getKit(testDb(), kitId))!).toMatchObject({ stale: false, status: "ready" });

    // Entries of other clients and months leave it alone.
    await createEntry(ctx, { date: "2026-08-25", duration: "1:00", description: "x", projectId: s.shop.id });
    await createEntry(ctx, { date: "2026-09-02", duration: "1:00", description: "x", projectId: s.chatbot.id });
    expect((await getKit(testDb(), kitId))!.stale).toBe(false);
    await deleteEntry(ctx, entry.id);
    kit = (await getKit(testDb(), kitId))!;
    expect(kit.stale).toBe(true);
    expect((await auditRows()).filter((r) => r.action === "mark_stale")).toHaveLength(2);
  });
});

describe("invoicing", () => {
  it("freezes the kit and bills and locks its entries", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { kitId } = await generateKit(ctx, s.motion.id, "2026-08", { writer: fakeWriter().writer });
    const acmeKit = await generateKit(ctx, s.acme.id, "2026-08", { writer: null });
    await markKitInvoiced(ctx, kitId, " RE0006 ");

    const kit = (await getKit(testDb(), kitId))!;
    expect(kit).toMatchObject({ status: "invoiced", invoiceNumber: "RE0006", invoicedAt: AFTER_AUGUST });
    expect(findBrick(kit.bricks, { key: "emailSubject", language: "de" })!.text).toBe("Rechnung RE0006 für August 2026");

    const entries = await testDb().select().from(timeEntries).where(eq(timeEntries.invoiceKitId, kitId));
    expect(entries).toHaveLength(3);
    expect(entries.every((e) => e.locked && e.billed)).toBe(true);
    const september = await testDb().select().from(timeEntries).where(eq(timeEntries.localDate, "2026-09-01"));
    expect(september[0]).toMatchObject({ locked: false, billed: false, invoiceKitId: null });

    // The invoiced kit no longer follows rates or entries.
    await updateClient(ctx, s.motion.id, {
      name: "4motionsports GmbH",
      invoiceLanguage: "de",
      taxCase: "domestic",
      color: "#5b7bd5",
      defaultHourlyRate: "90",
    });
    expect((await getKit(testDb(), kitId))!.totals).toEqual({ net: "1680.00", vat: "319.20", gross: "1999.20" });

    // The client's month is closed: no edits, no new entries, no regeneration.
    await expect(updateEntry(ctx, entries[0]!.id, { description: "Geändert" })).rejects.toMatchObject({ code: "LOCKED" });
    await expect(
      createEntry(ctx, { date: "2026-08-20", duration: "1:00", description: "Nachtrag", projectId: s.chatbot.id }),
    ).rejects.toMatchObject({ code: "LOCKED" });
    const loose = (await testDb().select().from(timeEntries).where(eq(timeEntries.description, "")))[0]!;
    await expect(updateEntry(ctx, loose.id, { projectId: s.chatbot.id })).rejects.toMatchObject({ code: "LOCKED" });
    await expect(generateKit(ctx, s.motion.id, "2026-08")).rejects.toMatchObject({ code: "LOCKED" });
    await expect(updateBrick(ctx, kitId, { key: "introduction", language: "de" }, "x")).rejects.toMatchObject({ code: "LOCKED" });
    await expect(deleteKit(ctx, kitId)).rejects.toMatchObject({ code: "LOCKED" });
    // Other clients and months stay open.
    await createEntry(ctx, { date: "2026-08-20", duration: "1:00", description: "Weiter", projectId: s.shop.id });
    await createEntry(ctx, { date: "2026-09-02", duration: "1:00", description: "Weiter", projectId: s.chatbot.id });

    expect((await testDb().select().from(monthReports))[0]!.status).toBe("open");
    await markKitInvoiced(ctx, acmeKit.kitId, "RE0007");
    expect((await testDb().select().from(monthReports))[0]!.status).toBe("closed");
    expect((await listClientKits(testDb(), s.motion.id)).map((k) => [k.period, k.invoiceNumber, k.totalGross])).toEqual([
      ["2026-08", "RE0006", "1999.20"],
    ]);
  });

  it("needs a unique number and no running timer in the month", async () => {
    const clock = movableClock(at("2026-08-31T20:00:00Z"));
    const ctx = testContext(clock.now);
    const s = await seedAugust(ctx);
    const motionKit = await generateKit(ctx, s.motion.id, "2026-08", { writer: null });
    const acmeKit = await generateKit(ctx, s.acme.id, "2026-08", { writer: null });

    await startTimer(ctx, { description: "Spät" });
    await expect(markKitInvoiced(ctx, motionKit.kitId, "RE0006")).rejects.toMatchObject({ code: "TIMER_RUNNING" });
    clock.set("2026-08-31T21:00:00Z");
    await stopTimer(ctx);

    await expect(markKitInvoiced(ctx, motionKit.kitId, "  ")).rejects.toMatchObject({ code: "VALIDATION", field: "invoiceNumber" });
    await markKitInvoiced(ctx, motionKit.kitId, "RE0006");
    await expect(markKitInvoiced(ctx, acmeKit.kitId, "RE0006")).rejects.toMatchObject({ code: "CONFLICT", field: "invoiceNumber" });
    await expect(markKitInvoiced(ctx, motionKit.kitId, "RE0008")).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("can be undone explicitly, which unlocks the entries and is logged", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { kitId } = await generateKit(ctx, s.motion.id, "2026-08", { writer: null });
    await markKitInvoiced(ctx, kitId, "RE0006");
    await unlockKit(ctx, kitId);

    const kit = (await getKit(testDb(), kitId))!;
    expect(kit).toMatchObject({ status: "ready", invoiceNumber: null, invoicedAt: null });
    expect(findBrick(kit.bricks, { key: "emailSubject", language: "de" })!.text).toBe("Rechnung [Rechnungsnummer] für August 2026");
    const entries = await testDb().select().from(timeEntries).where(eq(timeEntries.projectId, s.chatbot.id));
    expect(entries.every((e) => !e.locked && !e.billed && !e.invoiceKitId)).toBe(true);
    expect((await auditRows()).at(-1)).toMatchObject({
      action: "unlock",
      entityId: kitId,
      payload: { invoiceNumber: "RE0006", unlockedEntries: 3 },
    });
    // The number is free again.
    await markKitInvoiced(ctx, kitId, "RE0006");
  });
});

describe("month", () => {
  it("creates the missing kits and passes last month's text as the style reference", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const noRate = await createClient(ctx, { name: "Kürschners", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
    const pilot = await createProject(ctx, { clientId: noRate.id, name: "Pilot", status: "active", billableDefault: true });
    await createEntry(ctx, { date: "2026-08-05", duration: "1:00", description: "Workshop", projectId: pilot.id });
    await generateKit(ctx, s.acme.id, "2026-08", { writer: null });

    const { writer } = fakeWriter();
    const result = await generateMissingKits(ctx, "2026-08", { writer });
    expect(result.generated.map((g) => g.clientName)).toEqual(["4motionsports GmbH"]);
    expect(result.skipped).toEqual([
      { clientId: s.acme.id, clientName: "ACME BV", reason: "exists" },
      { clientId: noRate.id, clientName: "Kürschners", reason: "missingRate" },
    ]);

    const september = fakeWriter();
    await generateKit(testContext(at("2026-10-01T05:00:00Z")), s.motion.id, "2026-09", { writer: september.writer });
    expect(september.calls[0]!.styleReference).toBe(
      "Leistungen im August 2026: Konzeption der Produktsuche. Abrechnung nach Aufwand gemäß Zeiterfassung.",
    );

    const month = await getMonth(testDb(), "2026-08");
    expect(month.kits.map((k) => k.clientName)).toEqual(["4motionsports GmbH", "ACME BV"]);
    expect(month.withoutKit.map((c) => c.clientName)).toEqual(["Kürschners"]);
  });

  it("deletes a kit that is not invoiced", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { kitId } = await generateKit(ctx, s.motion.id, "2026-08", { writer: null });
    await deleteKit(ctx, kitId);
    expect(await getKit(testDb(), kitId)).toBeNull();
    expect((await auditRows()).at(-1)).toMatchObject({ action: "delete", entity: "invoice_kit", entityId: kitId });
  });

  it("lists months with hours, value and kit progress", async () => {
    const ctx = testContext(AFTER_AUGUST);
    const s = await seedAugust(ctx);
    const { kitId } = await generateKit(ctx, s.motion.id, "2026-08", { writer: null });
    await markKitInvoiced(ctx, kitId, "RE0006");
    const months = await listMonths(testDb(), "2026-12");
    expect(months.map((m) => m.period)).toEqual(["2026-12", "2026-09", "2026-08"]);
    expect(months[2]).toMatchObject({ billableMinutes: 1320, totalMinutes: 1470, net: "1870.00", kits: 1, invoiced: 1 });
    expect(months[1]).toMatchObject({ billableMinutes: 180, net: "240.00", kits: 0 });
  });
});
