import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testContext, testDb, truncateAll } from "@tests/db";
import { createClient, createProject, listClients, listProjects } from "@/modules/crm/service";
import { groupKey, importClockify, parseClockifyCsv, previewClockifyImport, type ImportTarget } from "./clockify";
import { listEntries } from "./service";

beforeEach(truncateAll);

/** Clockify's English detailed report: month-first dates, 12-hour times. */
const ENGLISH = [
  `"Project","Client","Description","Task","User","Group","Email","Tags","Billable","Start Date","Start Time","End Date","End Time","Duration (h)","Duration (decimal)","Billable Rate (EUR)","Billable Amount (EUR)"`,
  `"KI-Chatbot- und RAG-System","4motionsports GmbH","Retrieval tuning","","Marcel","","m@example.com","","Yes","12/03/2026","09:00:20 AM","12/03/2026","10:30:59 AM","01:30:39","1.51","80.00","120.80"`,
  `"KI-Chatbot- und RAG-System","4motionsports GmbH","Shopify webhook, ""orders""","Integration","Marcel","","m@example.com","","Yes","12/04/2026","01:15:00 PM","12/04/2026","02:00:40 PM","00:45:40","0.76","80.00","60.89"`,
  `"Website","Some Agency","Landing page","","Marcel","","m@example.com","","No","12/04/2026","03:00:00 PM","12/04/2026","04:00:00 PM","01:00:00","1.00","0","0"`,
  `"KÜ Chatbot-Pilot","Kürschners Politikdatenbank","Kickoff","Workshop","Marcel","","m@example.com","","Yes","12/05/2026","10:00:00 AM","12/05/2026","11:00:00 AM","01:00:00","1.00","0","0"`,
  `"","","Admin","","Marcel","","m@example.com","","","12/05/2026","11:00:00 AM","12/05/2026","11:20:00 AM","00:20:00","0.33","0","0"`,
].join("\r\n");

/** The German report: semicolons, day-first dotted dates, 24-hour times. */
const GERMAN = [
  "Projekt;Kunde;Beschreibung;Aufgabe;Benutzer;Gruppe;E-Mail;Tags;Abrechenbar;Startdatum;Startzeit;Enddatum;Endzeit;Dauer (h);Dauer (dezimal)",
  // Night of the spring DST change: 01:30 CET to 03:30 CEST is one real hour.
  "KÜ Chatbot-Pilot;Kürschners Politikdatenbank;Nachtschicht;;Marcel;;m@example.com;;Ja;29.03.2026;01:30:00;29.03.2026;03:30:00;01:00:00;1,00",
  "KÜ Chatbot-Pilot;Kürschners Politikdatenbank;Abstimmung;;Marcel;;m@example.com;;Nein;30.03.2026;14:00:00;30.03.2026;14:45:00;00:45:00;0,75",
].join("\n");

describe("parseClockifyCsv", () => {
  it("reads the English report: month-first dates, 12-hour times, minutes cut and rounded", () => {
    const parsed = parseClockifyCsv(ENGLISH);
    expect(parsed.errors).toEqual([]);
    expect(parsed.dateOrder).toBe("mdy");
    expect(parsed.dateOrderAmbiguous).toBe(true);
    expect(parsed.rows).toHaveLength(5);
    expect(parsed.rows[0]).toMatchObject({
      line: 2,
      client: "4motionsports GmbH",
      project: "KI-Chatbot- und RAG-System",
      description: "Retrieval tuning",
      billable: true,
      date: "2026-12-03",
      // 09:00:20 Berlin (UTC+1) is cut to 09:00.
      startedAt: new Date("2026-12-03T08:00:00Z"),
      // 1:30:39 rounds to 91 minutes.
      durationMinutes: 91,
    });
    expect(parsed.rows[1]).toMatchObject({
      description: 'Shopify webhook, "orders" (Integration)',
      startedAt: new Date("2026-12-04T12:15:00Z"),
      durationMinutes: 46,
    });
    expect(parsed.rows[2]).toMatchObject({ billable: false });
    expect(parsed.rows[4]).toMatchObject({ client: "", project: "", billable: null, durationMinutes: 20 });
  });

  it("lets the user override an ambiguous date order", () => {
    const parsed = parseClockifyCsv(ENGLISH, { dateOrder: "dmy" });
    expect(parsed.dateOrderAmbiguous).toBe(false);
    expect(parsed.rows[0]!.date).toBe("2026-03-12");
  });

  it("detects day-first slash dates when a day is above 12", () => {
    const csv = ENGLISH.replace("12/04/2026", "13/12/2026");
    const parsed = parseClockifyCsv(csv);
    expect(parsed.dateOrder).toBe("dmy");
    expect(parsed.dateOrderAmbiguous).toBe(false);
    expect(parsed.rows.find((r) => r.line === 3)!.date).toBe("2026-12-13");
  });

  it("reads the German report and times across the DST change", () => {
    const parsed = parseClockifyCsv(GERMAN);
    expect(parsed.errors).toEqual([]);
    expect(parsed.dateOrder).toBe("dmy");
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-03-29",
      startedAt: new Date("2026-03-29T00:30:00Z"),
      durationMinutes: 60,
      billable: true,
    });
    expect(parsed.rows[1]).toMatchObject({ startedAt: new Date("2026-03-30T12:00:00Z"), billable: false });
  });

  it("computes the duration from end date and time when no duration column exists", () => {
    const csv = [
      "Start Date,Start Time,End Date,End Time,Description",
      "01.12.2026,23:30,02.12.2026,00:15,Deploy",
    ].join("\n");
    expect(parseClockifyCsv(csv).rows[0]).toMatchObject({ date: "2026-12-01", durationMinutes: 45 });
  });

  it("reports broken rows by line and keeps the rest", () => {
    const csv = [
      "Start Date,Start Time,Duration (h),Description",
      "31.02.2026,09:00,01:00:00,Bad date",
      "01.12.2026,25:00,01:00:00,Bad time",
      "01.12.2026,09:00,soon,Bad duration",
      "01.12.2026,09:00,01:00:00,Fine",
    ].join("\n");
    const parsed = parseClockifyCsv(csv);
    expect(parsed.errors).toEqual([
      { line: 2, reason: "date" },
      { line: 3, reason: "time" },
      { line: 4, reason: "duration" },
    ]);
    expect(parsed.rows.map((r) => r.description)).toEqual(["Fine"]);
  });

  it("rejects files that are empty or not a detailed report", () => {
    expect(() => parseClockifyCsv("")).toThrow(expect.objectContaining({ code: "VALIDATION", details: { reason: "empty" } }));
    expect(() => parseClockifyCsv("Name,Amount\nA,1")).toThrow(
      expect.objectContaining({ code: "VALIDATION", details: { reason: "format" } }),
    );
  });
});

async function setUpCrm() {
  const ctx = testContext();
  const fourMotion = await createClient(ctx, { name: "4motionsports GmbH", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
  const chatbot = await createProject(ctx, { clientId: fourMotion.id, name: "KI-Chatbot- und RAG-System", status: "active", billableDefault: true });
  const kuerschners = await createClient(ctx, { name: "Kürschners Politikdatenbank", invoiceLanguage: "de", taxCase: "domestic", color: "#3ccf91" });
  const other = await createClient(ctx, { name: "Other GmbH", invoiceLanguage: "de", taxCase: "domestic", color: "#e8a33d" });
  const website = await createProject(ctx, { clientId: other.id, name: "Website", status: "active", billableDefault: false });
  return { chatbot, kuerschners, website };
}

function targetsFrom(groups: { key: string; suggestion: ImportTarget }[]): Record<string, ImportTarget> {
  return Object.fromEntries(groups.map((g) => [g.key, g.suggestion]));
}

describe("previewClockifyImport", () => {
  it("groups rows by client and project and suggests a mapping", async () => {
    const { chatbot, website } = await setUpCrm();
    const preview = await previewClockifyImport(testDb(), ENGLISH);
    expect(preview).toMatchObject({
      dateOrder: "mdy",
      dateOrderAmbiguous: true,
      entries: 5,
      minutes: 91 + 46 + 60 + 60 + 20,
      from: "2026-12-03",
      to: "2026-12-05",
      duplicates: 0,
      errors: [],
    });
    const byKey = new Map(preview.groups.map((g) => [g.key, g]));
    // Same client and project name.
    expect(byKey.get(groupKey({ client: "4motionsports GmbH", project: "KI-Chatbot- und RAG-System" }))).toMatchObject({
      entries: 2,
      minutes: 137,
      suggestion: { kind: "project", projectId: chatbot.id },
    });
    // The project name exists once, under another client.
    expect(byKey.get(groupKey({ client: "Some Agency", project: "Website" }))!.suggestion).toEqual({
      kind: "project",
      projectId: website.id,
    });
    // Unknown project of a known client: create it.
    expect(byKey.get(groupKey({ client: "Kürschners Politikdatenbank", project: "KÜ Chatbot-Pilot" }))!.suggestion).toEqual({
      kind: "create",
    });
    // No project at all.
    expect(byKey.get(groupKey({ client: "", project: "" }))!.suggestion).toEqual({ kind: "none" });
  });
});

describe("importClockify", () => {
  it("imports with the mapping, creates missing projects and skips duplicates on a second run", async () => {
    const { chatbot, kuerschners, website } = await setUpCrm();
    const ctx = testContext(new Date("2026-12-09T10:00:00Z"));
    const preview = await previewClockifyImport(testDb(), ENGLISH);
    const result = await importClockify(ctx, ENGLISH, { targets: targetsFrom(preview.groups) });
    expect(result).toEqual({ imported: 5, duplicates: 0, invalid: 0, createdClients: 0, createdProjects: 1 });

    const pilot = (await listProjects(testDb(), { clientId: kuerschners.id }))[0]!;
    expect(pilot.name).toBe("KÜ Chatbot-Pilot");

    const entries = await listEntries(testDb());
    expect(entries.map((e) => [e.localDate, e.project?.id ?? null, e.description, e.durationMinutes, e.billable])).toEqual([
      // No billable value in the file and no project: billable.
      ["2026-12-05", null, "Admin", 20, true],
      ["2026-12-05", pilot.id, "Kickoff (Workshop)", 60, true],
      ["2026-12-04", website.id, "Landing page", 60, false],
      ["2026-12-04", chatbot.id, 'Shopify webhook, "orders" (Integration)', 46, true],
      ["2026-12-03", chatbot.id, "Retrieval tuning", 91, true],
    ]);
    const first = entries.at(-1)!;
    expect(first.startedAt).toEqual(new Date("2026-12-03T08:00:00Z"));
    expect(first.endedAt).toEqual(new Date("2026-12-03T09:31:00Z"));

    const audit = await auditRows();
    const fromImport = audit.filter((r) => r.actor === "test-user" && r.createdAt >= new Date("2026-12-09T00:00:00Z"));
    expect(fromImport.map((r) => [r.action, r.entity])).toEqual(
      expect.arrayContaining([
        ["create", "project"],
        ["import", "time_entry"],
      ]),
    );
    const importRow = audit.find((r) => r.action === "import")!;
    expect(importRow.payload).toMatchObject({ source: "clockify", imported: 5, duplicates: 0 });

    const again = await importClockify(ctx, ENGLISH, { targets: targetsFrom(preview.groups) });
    expect(again).toMatchObject({ imported: 0, duplicates: 5, createdProjects: 0 });
    expect(await listEntries(testDb())).toHaveLength(5);
  });

  it("creates the client too when it does not exist", async () => {
    const preview = await previewClockifyImport(testDb(), GERMAN);
    const result = await importClockify(testContext(), GERMAN, { targets: targetsFrom(preview.groups) });
    expect(result).toMatchObject({ imported: 2, createdClients: 1, createdProjects: 1 });
    const [client] = await listClients(testDb());
    expect(client).toMatchObject({ name: "Kürschners Politikdatenbank", activeProjects: 1 });
    expect(client!.color).toMatch(/^#[0-9a-f]{6}$/);
    const entries = await listEntries(testDb());
    expect(entries.map((e) => e.billable)).toEqual([false, true]);
  });

  it("uses the project's billable default when the file has none", async () => {
    const ctx = testContext();
    const intern = await createClient(ctx, { name: "MDK intern", invoiceLanguage: "de", taxCase: "domestic", color: "#7d8597" });
    const admin = await createProject(ctx, { clientId: intern.id, name: "Verwaltung", status: "active", billableDefault: false });
    const csv = ["Project,Client,Start Date,Start Time,Duration (h),Description", "Verwaltung,MDK intern,01.12.2026,09:00,00:30:00,Buchhaltung"].join("\n");
    const preview = await previewClockifyImport(testDb(), csv);
    await importClockify(ctx, csv, { targets: targetsFrom(preview.groups) });
    const [entry] = await listEntries(testDb());
    expect(entry).toMatchObject({ projectId: admin.id, billable: false });
  });

  it("imports nothing when a mapped project does not exist", async () => {
    await setUpCrm();
    const preview = await previewClockifyImport(testDb(), ENGLISH);
    const targets = targetsFrom(preview.groups);
    targets[preview.groups[0]!.key] = { kind: "project", projectId: "00000000-0000-4000-8000-000000000000" };
    await expect(importClockify(testContext(), ENGLISH, { targets })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await listEntries(testDb())).toEqual([]);
    expect(await listProjects(testDb(), { includeArchived: true })).toHaveLength(2);
  });
});
