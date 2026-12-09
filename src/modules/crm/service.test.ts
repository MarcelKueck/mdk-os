import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testContext, testDb, truncateAll } from "@tests/db";
import { createEntry } from "@/modules/time/service";
import {
  createClient,
  createContact,
  createProject,
  deleteClient,
  deleteProject,
  getClient,
  getProject,
  listClients,
  listProjects,
  projectOptions,
  setClientArchived,
  setProjectArchived,
  updateClient,
  updateContact,
} from "./service";

beforeEach(truncateAll);

const fourMotion = {
  name: "4motionsports GmbH",
  legalForm: "GmbH",
  customerNumber: "10002",
  invoiceLanguage: "de",
  taxCase: "domestic",
  defaultHourlyRate: "80,00",
  color: "#5B7BD5",
} as const;

describe("clients", () => {
  it("normalize form input: decimal rates, blank fields, colours", async () => {
    const client = await createClient(testContext(), { ...fourMotion, address: "  ", vatId: "", paymentTermDays: "" });
    expect(client).toMatchObject({
      defaultHourlyRate: "80.00",
      address: null,
      vatId: null,
      paymentTermDays: null,
      roundingRule: null,
      color: "#5b7bd5",
    });
  });

  it("reject invalid rates and duplicate names or customer numbers", async () => {
    const ctx = testContext();
    await expect(createClient(ctx, { ...fourMotion, defaultHourlyRate: "1.680,00" })).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ["defaultHourlyRate"], message: "decimal" })],
    });
    await createClient(ctx, fourMotion);
    await expect(createClient(ctx, { ...fourMotion, name: "4MOTIONSPORTS GMBH", customerNumber: null })).rejects.toMatchObject({
      code: "CONFLICT",
      field: "name",
    });
    await expect(createClient(ctx, { ...fourMotion, name: "Other GmbH" })).rejects.toMatchObject({
      code: "CONFLICT",
      field: "customerNumber",
    });
  });

  it("log updates with the changed fields only, and nothing for a no-op", async () => {
    const ctx = testContext();
    const client = await createClient(ctx, fourMotion);
    await updateClient(ctx, client.id, fourMotion);
    await updateClient(ctx, client.id, { ...fourMotion, paymentTermDays: "30" });
    const updates = (await auditRows()).filter((r) => r.action === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]!.payload).toEqual({ before: { paymentTermDays: null }, after: { paymentTermDays: 30 } });
  });

  it("can be archived, and deleted only without projects", async () => {
    const ctx = testContext();
    const client = await createClient(ctx, fourMotion);
    await createProject(ctx, { clientId: client.id, name: "Chatbot", status: "active", billableDefault: true });
    await expect(deleteClient(ctx, client.id)).rejects.toMatchObject({ code: "IN_USE" });

    await setClientArchived(ctx, client.id, true);
    expect(await listClients(testDb())).toHaveLength(0);
    expect(await listClients(testDb(), { includeArchived: true })).toHaveLength(1);

    const empty = await createClient(ctx, { ...fourMotion, name: "Empty", customerNumber: null });
    await deleteClient(ctx, empty.id);
    expect(await getClient(testDb(), empty.id)).toBeNull();
  });
});

describe("contacts", () => {
  it("keep one billing contact per client by moving the mark", async () => {
    const ctx = testContext();
    const client = await createClient(ctx, fourMotion);
    const lucas = await createContact(ctx, client.id, { name: "Lucas Brunner", salutation: "mr", isBillingContact: "on" });
    const other = await createContact(ctx, client.id, { name: "Anna Example", salutation: "ms", email: "" });
    expect(other.email).toBeNull();

    await updateContact(ctx, other.id, { name: "Anna Example", salutation: "ms", isBillingContact: true });
    const detail = await getClient(testDb(), client.id);
    expect(detail!.contacts.map((c) => [c.name, c.isBillingContact])).toEqual([
      ["Anna Example", true],
      ["Lucas Brunner", false],
    ]);
    expect(lucas.isBillingContact).toBe(true);
  });
});

describe("projects", () => {
  it("fall back to the client's rate and colour", async () => {
    const ctx = testContext();
    const client = await createClient(ctx, fourMotion);
    const project = await createProject(ctx, { clientId: client.id, name: "Chatbot", status: "active", billableDefault: true });
    const withOwn = await createProject(ctx, {
      clientId: client.id,
      name: "Workshop",
      status: "active",
      billableDefault: true,
      hourlyRate: "95",
      color: "#3ccf91",
    });
    expect(await getProject(testDb(), project.id)).toMatchObject({ rate: "80.00", displayColor: "#5b7bd5" });
    expect(await getProject(testDb(), withOwn.id)).toMatchObject({ rate: "95.00", displayColor: "#3ccf91" });
  });

  it("need a positive budget and a name unique per client", async () => {
    const ctx = testContext();
    const client = await createClient(ctx, fourMotion);
    const base = { clientId: client.id, name: "Chatbot", status: "active", billableDefault: true } as const;
    await expect(createProject(ctx, { ...base, budgetHours: "0" })).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ["budgetHours"] })],
    });
    await createProject(ctx, { ...base, budgetHours: "40" });
    await expect(createProject(ctx, { ...base, name: "chatbot" })).rejects.toMatchObject({ code: "CONFLICT", field: "name" });
  });

  it("leave the picker when archived but keep their history", async () => {
    const ctx = testContext();
    const client = await createClient(ctx, fourMotion);
    const project = await createProject(ctx, { clientId: client.id, name: "Chatbot", status: "active", billableDefault: true });
    await createEntry(ctx, { date: "2026-12-09", projectId: project.id, duration: "1" });
    await setProjectArchived(ctx, project.id, true);

    expect(await projectOptions(testDb())).toEqual([]);
    const kept = await projectOptions(testDb(), { include: [project.id] });
    expect(kept[0]!.projects[0]).toMatchObject({ id: project.id, archived: true });
    expect(await listProjects(testDb())).toHaveLength(0);
    await expect(deleteProject(ctx, project.id)).rejects.toMatchObject({ code: "IN_USE" });
  });

  it("group the picker by client, sorted by name", async () => {
    const ctx = testContext();
    const b = await createClient(ctx, { ...fourMotion, name: "Kürschners Politikdatenbank", customerNumber: null });
    const a = await createClient(ctx, fourMotion);
    await createProject(ctx, { clientId: b.id, name: "KÜ Chatbot-Pilot", status: "active", billableDefault: true });
    await createProject(ctx, { clientId: a.id, name: "Zeta", status: "active", billableDefault: true });
    await createProject(ctx, { clientId: a.id, name: "Alpha", status: "active", billableDefault: true });
    const groups = await projectOptions(testDb());
    expect(groups.map((g) => [g.clientName, g.projects.map((p) => p.name)])).toEqual([
      ["4motionsports GmbH", ["Alpha", "Zeta"]],
      ["Kürschners Politikdatenbank", ["KÜ Chatbot-Pilot"]],
    ]);
  });
});
