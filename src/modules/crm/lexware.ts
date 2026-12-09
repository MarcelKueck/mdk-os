import { eq } from "drizzle-orm";
import { z } from "zod";
import { diff, writeAudit } from "@/lib/audit";
import { lexwareFailure, requireLexware, type LexwareClient, type LexwareContact } from "@/lib/lexware";
import { ServiceError, type ServiceContext } from "@/lib/service";
import { clients, type Client } from "./schema";
import { clientConflict, clientInput } from "./service";

/**
 * "Import from Lexware": a client takes its name, billing address, VAT ID
 * and customer number from the contact already stored in Lexware Office,
 * and keeps the link, which the Lexware draft needs. Empty fields in Lexware
 * leave the client's own value alone.
 */

export type LexwareDeps = { lexware: LexwareClient | null };

/** A Lexware customer as the import dialog lists it. */
export type LexwareContactOption = {
  id: string;
  name: string;
  customerNumber: string | null;
  address: string | null;
  vatId: string | null;
};

const COUNTRIES = new Intl.DisplayNames(["de"], { type: "region" });

function contactName(contact: LexwareContact): string {
  const company = contact.company?.name?.trim();
  if (company) return company;
  return [contact.person?.firstName, contact.person?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

/** The first billing address as lines; the country only outside Germany. */
function contactAddress(contact: LexwareContact): string | null {
  const billing = contact.addresses?.billing?.[0];
  if (!billing) return null;
  const country = billing.countryCode?.trim().toUpperCase();
  const lines = [
    billing.supplement,
    billing.street,
    [billing.zip, billing.city]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" "),
    country && country !== "DE" ? (COUNTRIES.of(country) ?? country) : null,
  ]
    .map((line) => line?.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : null;
}

export function contactOption(contact: LexwareContact): LexwareContactOption {
  const number = contact.roles?.customer?.number;
  return {
    id: contact.id,
    name: contactName(contact),
    customerNumber: number === null || number === undefined || String(number).trim() === "" ? null : String(number).trim(),
    address: contactAddress(contact),
    vatId: contact.company?.vatRegistrationId?.trim() || null,
  };
}

/** Customers in Lexware by customer number (digits only) or by part of the name (three letters or more). */
export async function searchLexwareContacts(query: string, deps: LexwareDeps): Promise<LexwareContactOption[]> {
  const lexware = requireLexware(deps.lexware);
  const text = query.trim();
  const filter = /^\d{1,12}$/.test(text) ? { number: text } : text.length >= 3 ? { name: text } : null;
  if (!filter) {
    throw new ServiceError("VALIDATION", "A customer number or at least three letters", { field: "query", details: { reason: "required" } });
  }
  try {
    const contacts = await lexware.findContacts(filter);
    return contacts
      .filter((contact) => !contact.archived)
      .map(contactOption)
      .filter((option) => option.name);
  } catch (error) {
    throw lexwareFailure(error);
  }
}

const importFields = clientInput.pick({ name: true, address: true, vatId: true, customerNumber: true });

export async function importLexwareContact(ctx: ServiceContext, clientId: string, contactId: string, deps: LexwareDeps): Promise<Client> {
  const lexware = requireLexware(deps.lexware);
  if (!z.uuid().safeParse(clientId).success) throw new ServiceError("NOT_FOUND");
  if (!contactId.trim()) throw new ServiceError("VALIDATION", "No contact chosen", { field: "contactId", details: { reason: "required" } });

  let contact: LexwareContact;
  try {
    contact = await lexware.getContact(contactId.trim());
  } catch (error) {
    throw lexwareFailure(error);
  }
  const option = contactOption(contact);
  const fields = importFields.parse({
    name: option.name,
    address: option.address,
    vatId: option.vatId,
    customerNumber: option.customerNumber,
  });

  try {
    return await ctx.db.transaction(async (tx) => {
      const [existing] = await tx.select().from(clients).where(eq(clients.id, clientId)).for("update");
      if (!existing) throw new ServiceError("NOT_FOUND");
      const data = {
        name: fields.name,
        address: fields.address ?? existing.address,
        vatId: fields.vatId ?? existing.vatId,
        customerNumber: fields.customerNumber ?? existing.customerNumber,
        lexwareContactId: contact.id,
      };
      const changes = diff(existing, data);
      if (!changes) return existing;
      const [client] = await tx
        .update(clients)
        .set({ ...data, updatedAt: ctx.now() })
        .where(eq(clients.id, clientId))
        .returning();
      await writeAudit(tx, ctx.actor, { action: "lexware_import", entity: "client", entityId: clientId, payload: changes });
      return client!;
    });
  } catch (error) {
    throw clientConflict(error);
  }
}
