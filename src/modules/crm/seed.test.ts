import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testContext, testDb, truncateAll } from "@tests/db";
import { getClient, listClients, listProjects, updateClient } from "./service";
import { seedCrm } from "./seed";

beforeEach(truncateAll);

describe("seedCrm", () => {
  it("creates the clients, contact and projects from the plan", async () => {
    const report = await seedCrm(testContext());
    expect(report.existing).toEqual([]);
    const clients = await listClients(testDb());
    expect(clients.map((c) => [c.name, c.activeProjects])).toEqual([
      ["4motionsports GmbH", 1],
      ["Kürschners Politikdatenbank", 1],
      ["MDK intern", 2],
    ]);
    const fourMotion = clients[0]!;
    expect(fourMotion).toMatchObject({ customerNumber: "10002", defaultHourlyRate: "80.00", address: null, vatId: null });
    const detail = await getClient(testDb(), fourMotion.id);
    expect(detail!.contacts).toEqual([expect.objectContaining({ name: "Lucas Brunner", salutation: "mr", isBillingContact: true })]);
    const [chatbot] = await listProjects(testDb(), { clientId: fourMotion.id });
    expect(chatbot).toMatchObject({
      name: "KI-Chatbot- und RAG-System",
      rate: "80.00",
      invoiceTitleDe: "Weiterentwicklung KI-Chatbot- und RAG-System",
    });
    expect(chatbot!.closingNoteDe).toContain("RE0002");
    const internal = await listProjects(testDb(), { clientId: clients[2]!.id });
    expect(internal.map((p) => [p.name, p.billableDefault])).toEqual([
      ["Akquise", false],
      ["Verwaltung", false],
    ]);
    // Every change goes through the services, so each has an audit row.
    expect((await auditRows()).filter((r) => r.action === "create")).toHaveLength(3 + 1 + 4);
  });

  it("runs again without duplicates and keeps edits", async () => {
    const ctx = testContext();
    await seedCrm(ctx);
    const [fourMotion] = await listClients(testDb());
    await updateClient(ctx, fourMotion!.id, {
      name: fourMotion!.name,
      invoiceLanguage: "en",
      taxCase: "domestic",
      color: fourMotion!.color,
      address: "Musterstraße 1",
    });
    const again = await seedCrm(ctx);
    expect(again.created).toEqual([]);
    expect(await listClients(testDb())).toHaveLength(3);
    const detail = await getClient(testDb(), fourMotion!.id);
    expect(detail!.client).toMatchObject({ invoiceLanguage: "en", address: "Musterstraße 1" });
  });
});
