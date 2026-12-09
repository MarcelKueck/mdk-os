import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testContext, testDb, truncateAll } from "@tests/db";
import type { MailMessage, Mailer } from "@/lib/mailer";
import { isServiceError, type ServiceContext } from "@/lib/service";
import { updateSetting } from "@/lib/settings";
import { createClient, createProject } from "@/modules/crm/service";
import { createEntry } from "@/modules/time/service";
import { invoiceKits, monthReports } from "./schema";
import { runMonthEnd, sendTestSummary } from "./month-end";

beforeEach(truncateAll);

const BASE_URL = "https://app.example.com";

/** A mailer that keeps what it sends, or fails like a refused login. */
function fakeMailer({ fail = false }: { fail?: boolean } = {}) {
  const sent: MailMessage[] = [];
  const mailer: Mailer = {
    transport: "smtp",
    from: "os@example.com",
    async send(message) {
      if (fail) throw new Error("535 Username and Password not accepted");
      sent.push(message);
    },
  };
  return { mailer, sent };
}

/** August 2026: 21 billable hours for 4motionsports <Shop> at 80 €, two hours of admin. */
async function seedAugust(ctx: ServiceContext) {
  const motion = await createClient(ctx, {
    name: "4motionsports <Shop> GmbH",
    customerNumber: "10002",
    invoiceLanguage: "de",
    taxCase: "domestic",
    color: "#5b7bd5",
    defaultHourlyRate: "80",
  });
  const chatbot = await createProject(ctx, {
    clientId: motion.id,
    name: "KI-Chatbot",
    status: "active",
    billableDefault: true,
    scopeNoteDe: "Weiterentwicklung des KI-Chatbots",
    scopeNoteEn: "Further development of the AI chatbot",
  });
  const internal = await createClient(ctx, { name: "MDK intern", invoiceLanguage: "de", taxCase: "domestic", color: "#7d8597" });
  const admin = await createProject(ctx, { clientId: internal.id, name: "Verwaltung", status: "active", billableDefault: false });
  for (const date of ["2026-08-03", "2026-08-10", "2026-08-17"]) {
    await createEntry(ctx, { date, duration: "7:00", description: "Produktsuche", projectId: chatbot.id });
  }
  await createEntry(ctx, { date: "2026-08-14", duration: "2:00", description: "Buchhaltung", projectId: admin.id });
  return { motion, chatbot };
}

const run = (now: string, mailer: Mailer | null) => runMonthEnd(testContext(new Date(now)), { mailer, baseUrl: BASE_URL, writer: null });

async function report(period: string) {
  const [row] = await testDb().select().from(monthReports).where(eq(monthReports.period, period));
  return row;
}

describe("month-end job", () => {
  it("waits for 07:00 Berlin time and the send day, in summer and in winter", async () => {
    await seedAugust(testContext(new Date("2026-09-01T04:00:00Z")));
    const { mailer, sent } = fakeMailer();
    // 06:30 summer time.
    expect(await run("2026-09-01T04:30:00Z", mailer)).toEqual({ status: "skipped", reason: "before_hour" });
    // A week after the send day nothing happens any more.
    expect(await run("2026-09-08T05:00:00Z", mailer)).toEqual({ status: "skipped", reason: "not_send_day" });
    // 06:00 winter time on 1 November is too early, 07:00 is not.
    expect(await run("2026-11-01T05:00:00Z", mailer)).toEqual({ status: "skipped", reason: "before_hour" });
    expect(await run("2026-11-01T06:00:00Z", mailer)).toMatchObject({ status: "done", period: "2026-10", generated: 0, emailed: true });
    expect(sent).toHaveLength(1);

    await updateSetting(testContext(), "monthEnd.sendDay", 3);
    expect(await run("2026-09-02T05:00:00Z", mailer)).toEqual({ status: "skipped", reason: "not_send_day" });
    expect(await run("2026-09-03T05:00:00Z", mailer)).toMatchObject({ status: "done", period: "2026-08" });
  });

  it("creates the kits, sends the summary with the entries as CSV and does it only once", async () => {
    await seedAugust(testContext(new Date("2026-09-01T04:00:00Z")));
    const { mailer, sent } = fakeMailer();

    const result = await run("2026-09-01T05:00:00Z", mailer);
    expect(result).toEqual({ status: "done", period: "2026-08", generated: 1, aiFailed: 0, emailed: true });

    const kits = await testDb().select().from(invoiceKits);
    expect(kits).toHaveLength(1);
    expect(sent).toHaveLength(1);
    const mail = sent[0]!;
    expect(mail.to).toBe("marcel@marcelkueck.dev");
    expect(mail.subject).toBe("Monatsabschluss August 2026: 21,00 h, 1.680,00 € netto");
    expect(mail.text).toContain("21,00 h abrechenbar, 1.680,00 € netto, 1.999,20 € brutto.");
    expect(mail.text).toContain("KI-Chatbot: 21,00 h × 80,00 € = 1.680,00 €, erfasst 21:00 h");
    expect(mail.text).toContain(`Rechnung für 4motionsports <Shop> GmbH öffnen: ${BASE_URL}/de/monat/2026-08#kit-${kits[0]!.id}`);
    expect(mail.text).toContain("MDK intern · Verwaltung: 2:00 h");
    expect(mail.text).toContain("Alles in Ordnung: keine offenen Punkte.");
    expect(mail.text).toContain(`Einstellungen (${BASE_URL}/de/einstellungen)`);
    expect(mail.text).not.toContain("Rechnungstexte");
    // Names are escaped in the HTML part.
    expect(mail.html).toContain("4motionsports &lt;Shop&gt; GmbH");
    expect(mail.html).not.toContain("<Shop>");
    expect(mail.html).toContain(`href="${BASE_URL}/de/monat/2026-08#kit-${kits[0]!.id}"`);
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments![0]).toMatchObject({ filename: "zeiten_2026-08.csv", contentType: "text/csv; charset=utf-8" });
    const csv = mail.attachments![0]!.content;
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.trim().split("\n")).toHaveLength(5);

    const row = await report("2026-08");
    expect(row).toMatchObject({ status: "sent", jobStartedAt: null });
    expect(row!.emailedAt).toEqual(new Date("2026-09-01T05:00:00Z"));
    expect(row!.snapshot).toMatchObject({ summary: { period: "2026-08", totals: { net: "1680.00" } } });
    expect((await auditRows()).filter((r) => r.action === "month_end")).toEqual([
      expect.objectContaining({
        entity: "month_report",
        entityId: row!.id,
        actor: "test-user",
        payload: { period: "2026-08", kits: ["4motionsports <Shop> GmbH"], skipped: [], emailed: true },
      }),
    ]);

    // The run an hour later, and the next mornings, find the month done.
    expect(await run("2026-09-01T06:00:00Z", mailer)).toEqual({ status: "skipped", reason: "done", period: "2026-08" });
    expect(await run("2026-09-02T05:00:00Z", mailer)).toEqual({ status: "skipped", reason: "done", period: "2026-08" });
    expect(sent).toHaveLength(1);
  });

  it("tries again after a failed delivery without creating the kits twice", async () => {
    await seedAugust(testContext(new Date("2026-09-01T04:00:00Z")));
    const failing = fakeMailer({ fail: true });
    const error = await run("2026-09-01T05:00:00Z", failing.mailer).catch((e: unknown) => e);
    expect(isServiceError(error) && error.code).toBe("MAIL_FAILED");
    expect(String((error as Error).message)).toContain("535");
    expect(await report("2026-08")).toMatchObject({ snapshot: null, emailedAt: null, jobStartedAt: null });
    expect(await testDb().select().from(invoiceKits)).toHaveLength(1);

    const working = fakeMailer();
    expect(await run("2026-09-01T06:00:00Z", working.mailer)).toMatchObject({ status: "done", generated: 0, emailed: true });
    expect(working.sent).toHaveLength(1);
    expect(await testDb().select().from(invoiceKits)).toHaveLength(1);
  });

  it("fails without a mailer while the email is on, and closes the month without email when it is off", async () => {
    await seedAugust(testContext(new Date("2026-09-01T04:00:00Z")));
    const error = await run("2026-09-01T05:00:00Z", null).catch((e: unknown) => e);
    expect(isServiceError(error) && error.code).toBe("MAIL_NOT_CONFIGURED");

    await updateSetting(testContext(), "monthEnd.sendEmail", false);
    expect(await run("2026-09-02T05:00:00Z", null)).toEqual({ status: "done", period: "2026-08", generated: 0, aiFailed: 0, emailed: false });
    expect(await report("2026-08")).toMatchObject({ status: "open", emailedAt: null });
    expect((await report("2026-08"))!.snapshot).not.toBeNull();
  });

  it("leaves a month to a run that is still busy, and takes over after 15 minutes", async () => {
    await seedAugust(testContext(new Date("2026-09-01T04:00:00Z")));
    await testDb().insert(monthReports).values({ period: "2026-08", jobStartedAt: new Date("2026-09-01T05:00:00Z") });
    const { mailer, sent } = fakeMailer();
    expect(await run("2026-09-01T05:10:00Z", mailer)).toEqual({ status: "skipped", reason: "running", period: "2026-08" });
    expect(await run("2026-09-01T05:16:00Z", mailer)).toMatchObject({ status: "done", emailed: true });
    expect(sent).toHaveLength(1);
  });

  it("adds the invoice texts and writes in English when the settings say so", async () => {
    await seedAugust(testContext(new Date("2026-09-01T04:00:00Z")));
    await updateSetting(testContext(), "monthEnd.includeInvoiceTexts", true);
    await updateSetting(testContext(), "monthEnd.attachCsv", false);
    await updateSetting(testContext(), "language.interface", "en");
    const { mailer, sent } = fakeMailer();
    await run("2026-09-01T05:00:00Z", mailer);
    const mail = sent[0]!;
    expect(mail.subject).toBe("Month-end August 2026: 21.00 h, €1,680.00 net");
    expect(mail.text).toContain(`${BASE_URL}/en/month/2026-08#kit-`);
    expect(mail.text).toContain("Invoice texts: 4motionsports <Shop> GmbH");
    // The kit itself stays in the client's invoice language.
    expect(mail.text).toContain("Weiterentwicklung des KI-Chatbots");
    expect(mail.html).toContain("Invoice texts: 4motionsports &lt;Shop&gt; GmbH");
    expect(mail.attachments).toEqual([]);
  });

  it("sends a test summary of last month from the settings without closing it", async () => {
    await seedAugust(testContext(new Date("2026-09-01T04:00:00Z")));
    const { mailer, sent } = fakeMailer();
    const ctx = testContext(new Date("2026-09-20T10:00:00Z"));
    expect(await sendTestSummary(ctx, { mailer, baseUrl: BASE_URL })).toEqual({ period: "2026-08", recipient: "marcel@marcelkueck.dev" });
    expect(sent[0]!.subject).toBe("Test: Monatsabschluss August 2026: 21,00 h, 1.680,00 € netto");
    expect(sent[0]!.text).toContain("Testmail aus den Einstellungen");
    expect(await report("2026-08")).toBeUndefined();
    expect(await testDb().select().from(invoiceKits)).toHaveLength(0);

    const error = await sendTestSummary(ctx, { mailer: null, baseUrl: BASE_URL }).catch((e: unknown) => e);
    expect(isServiceError(error) && error.code).toBe("MAIL_NOT_CONFIGURED");
  });
});
