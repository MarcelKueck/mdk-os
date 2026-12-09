import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testContext, testDb, truncateAll } from "@tests/db";
import { LexwareError, type LexwareClient, type LexwareContact } from "@/lib/lexware";
import { clients } from "./schema";
import { contactOption, importLexwareContact, searchLexwareContacts } from "./lexware";
import { createClient } from "./service";

beforeEach(truncateAll);

const MOTION: LexwareContact = {
  id: "contact-4motion",
  roles: { customer: { number: 10002 } },
  company: { name: "4motionsports GmbH", vatRegistrationId: "DE298765432" },
  addresses: { billing: [{ supplement: "Haus B", street: "Leopoldstraße 12", zip: "80802", city: "München", countryCode: "DE" }] },
};
const ALPINE: LexwareContact = {
  id: "contact-alpine",
  roles: { customer: { number: "10007" } },
  company: { name: "Alpine Labs AG" },
  addresses: { billing: [{ street: "Bahnhofstrasse 1", zip: "8001", city: "Zürich", countryCode: "CH" }] },
};
const ARCHIVED: LexwareContact = { id: "contact-old", company: { name: "Alte Firma GmbH" }, archived: true };

function fakeLexware(contacts: LexwareContact[]) {
  const searches: unknown[] = [];
  const client: LexwareClient = {
    profile: async () => ({}),
    async findContacts(filter) {
      searches.push(filter);
      return "number" in filter
        ? contacts.filter((c) => String(c.roles?.customer?.number) === filter.number)
        : contacts.filter((c) => c.company?.name?.toLowerCase().includes(filter.name.toLowerCase()));
    },
    async getContact(id) {
      const contact = contacts.find((c) => c.id === id);
      if (!contact) throw new LexwareError("not_found", "Lexware answered 404 to GET /v1/contacts", { status: 404 });
      return contact;
    },
    createInvoice: async () => ({ id: "unused" }),
    getInvoice: async () => {
      throw new Error("unused");
    },
    getPayments: async () => ({}),
  };
  return { client, searches };
}

describe("import from Lexware", () => {
  it("lists customers with name, number, address lines and VAT ID", async () => {
    expect(contactOption(MOTION)).toEqual({
      id: "contact-4motion",
      name: "4motionsports GmbH",
      customerNumber: "10002",
      address: "Haus B\nLeopoldstraße 12\n80802 München",
      vatId: "DE298765432",
    });
    expect(contactOption(ALPINE).address).toBe("Bahnhofstrasse 1\n8001 Zürich\nSchweiz");
    expect(contactOption({ id: "p", person: { firstName: "Lucas", lastName: "Brunner" } })).toMatchObject({ name: "Lucas Brunner", address: null });

    const lexware = fakeLexware([MOTION, ALPINE, ARCHIVED]);
    expect((await searchLexwareContacts(" 10002 ", { lexware: lexware.client })).map((c) => c.id)).toEqual(["contact-4motion"]);
    expect((await searchLexwareContacts("gmbh", { lexware: lexware.client })).map((c) => c.id)).toEqual(["contact-4motion"]);
    expect(lexware.searches).toEqual([{ number: "10002" }, { name: "gmbh" }]);
    await expect(searchLexwareContacts("ab", { lexware: lexware.client })).rejects.toMatchObject({ code: "VALIDATION", field: "query" });
    await expect(searchLexwareContacts("10002", { lexware: null })).rejects.toMatchObject({ code: "LEXWARE_NOT_CONFIGURED" });
  });

  it("fills the client from its Lexware contact, links it and logs the change", async () => {
    const ctx = testContext(new Date("2026-12-09T10:00:00Z"));
    const client = await createClient(ctx, {
      name: "4motionsports",
      address: "Alte Adresse",
      notes: "bleibt",
      invoiceLanguage: "de",
      taxCase: "domestic",
      color: "#5b7bd5",
    });
    const lexware = fakeLexware([MOTION, ALPINE]);
    const updated = await importLexwareContact(ctx, client.id, "contact-4motion", { lexware: lexware.client });
    expect(updated).toMatchObject({
      name: "4motionsports GmbH",
      address: "Haus B\nLeopoldstraße 12\n80802 München",
      vatId: "DE298765432",
      customerNumber: "10002",
      lexwareContactId: "contact-4motion",
      notes: "bleibt",
    });
    const audit = (await auditRows()).at(-1)!;
    expect(audit).toMatchObject({ action: "lexware_import", entity: "client", entityId: client.id });
    expect(audit.payload).toMatchObject({
      before: { name: "4motionsports", lexwareContactId: null },
      after: { name: "4motionsports GmbH", lexwareContactId: "contact-4motion" },
    });

    // Again with nothing new: no change, no log entry. Empty Lexware fields keep the client's values.
    const count = (await auditRows()).length;
    await importLexwareContact(ctx, client.id, "contact-4motion", { lexware: lexware.client });
    expect((await auditRows()).length).toBe(count);
    await testDb().update(clients).set({ vatId: "CHE-123.456.789" }).where(eq(clients.id, client.id));
    const alpine = await importLexwareContact(ctx, client.id, "contact-alpine", { lexware: lexware.client });
    expect(alpine).toMatchObject({ name: "Alpine Labs AG", vatId: "CHE-123.456.789", customerNumber: "10007" });
  });

  it("refuses a customer number another client has, and reports Lexware's answer", async () => {
    const ctx = testContext();
    await createClient(ctx, { name: "Schon da GmbH", customerNumber: "10002", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
    const client = await createClient(ctx, { name: "Neu", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
    const lexware = fakeLexware([MOTION]);
    await expect(importLexwareContact(ctx, client.id, "contact-4motion", { lexware: lexware.client })).rejects.toMatchObject({
      code: "CONFLICT",
      field: "customerNumber",
    });
    await expect(importLexwareContact(ctx, client.id, "missing", { lexware: lexware.client })).rejects.toMatchObject({
      code: "LEXWARE_FAILED",
      details: { reason: "not_found" },
    });
  });
});
