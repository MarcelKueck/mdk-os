import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testContext, testDb, truncateAll } from "@tests/db";
import { createClient, createProject } from "@/modules/crm/service";
import { DEFAULT_TEMPLATES, renderTemplate, resetTemplate, resolveTemplates, saveTemplate } from ".";

beforeEach(truncateAll);

describe("templates", () => {
  it("fill placeholders and leave unknown ones visible", () => {
    expect(renderTemplate("Leistungen im {monat} {jahr}: {schwerpunkte}. {tippfehler}", { monat: "August", jahr: "2026" })).toBe(
      "Leistungen im August 2026: {schwerpunkte}. {tippfehler}",
    );
  });

  it("resolve project over client over global over default", async () => {
    const ctx = testContext();
    const client = await createClient(ctx, { name: "4motionsports GmbH", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
    const project = await createProject(ctx, { clientId: client.id, name: "Chatbot", status: "active", billableDefault: true });
    const other = await createProject(ctx, { clientId: client.id, name: "Wartung", status: "active", billableDefault: true });

    expect((await resolveTemplates(testDb(), { clientId: client.id })).paymentTerms).toEqual(DEFAULT_TEMPLATES.paymentTerms);

    await saveTemplate(ctx, { key: "paymentTerms", language: "de", body: "Global." });
    await saveTemplate(ctx, { key: "paymentTerms", language: "de", body: "Kunde.", clientId: client.id });
    await saveTemplate(ctx, { key: "paymentTerms", language: "de", body: "Projekt.", projectId: project.id });

    expect((await resolveTemplates(testDb())).paymentTerms.de).toBe("Global.");
    expect((await resolveTemplates(testDb(), { clientId: client.id })).paymentTerms.de).toBe("Kunde.");
    expect((await resolveTemplates(testDb(), { clientId: client.id, projectIds: [other.id, project.id] })).paymentTerms.de).toBe("Projekt.");
    expect((await resolveTemplates(testDb(), { clientId: client.id })).paymentTerms.en).toBe(DEFAULT_TEMPLATES.paymentTerms.en);

    await resetTemplate(ctx, { key: "paymentTerms", language: "de", clientId: client.id });
    expect((await resolveTemplates(testDb(), { clientId: client.id })).paymentTerms.de).toBe("Global.");
  });

  it("log every change and skip saves that change nothing", async () => {
    const ctx = testContext();
    await saveTemplate(ctx, { key: "introduction", language: "en", body: "Hello" });
    await saveTemplate(ctx, { key: "introduction", language: "en", body: "Hello " });
    await saveTemplate(ctx, { key: "introduction", language: "en", body: "Hi" });
    await resetTemplate(ctx, { key: "introduction", language: "en" });
    await resetTemplate(ctx, { key: "introduction", language: "en" });
    const rows = (await auditRows()).filter((r) => r.entity === "text_template");
    expect(rows.map((r) => [r.action, r.entityId])).toEqual([
      ["create", "introduction:en:global"],
      ["update", "introduction:en:global"],
      ["delete", "introduction:en:global"],
    ]);
    expect(rows[1]!.payload).toEqual({ before: "Hello", after: "Hi" });
  });

  it("refuse a text for both a client and a project, and unknown owners", async () => {
    const ctx = testContext();
    await expect(
      saveTemplate(ctx, {
        key: "introduction",
        language: "de",
        body: "x",
        clientId: "11111111-1111-4111-8111-111111111111",
        projectId: "22222222-2222-4222-8222-222222222222",
      }),
    ).rejects.toThrow();
    await expect(
      saveTemplate(ctx, { key: "introduction", language: "de", body: "x", clientId: "11111111-1111-4111-8111-111111111111" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
