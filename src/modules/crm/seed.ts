import { and, eq, sql } from "drizzle-orm";
import type { ServiceContext } from "@/lib/service";
import { clients, contacts, projects } from "./schema";
import { createClient, createContact, createProject, type ClientInput, type ContactInput, type ProjectInput } from "./service";

/**
 * Start data from the plan: the two clients of the first invoices, taken from
 * RE0005, and an internal client for unpaid time. Nothing is invented: fields
 * the plan does not give (addresses, VAT IDs, the pilot's rate) stay empty.
 */
type SeedClient = {
  client: ClientInput;
  contacts: ContactInput[];
  projects: Omit<ProjectInput, "clientId">[];
};

export const SEED: SeedClient[] = [
  {
    client: {
      name: "4motionsports GmbH",
      legalForm: "GmbH",
      customerNumber: "10002",
      invoiceLanguage: "de",
      taxCase: "domestic",
      defaultHourlyRate: "80.00",
      color: "#5b7bd5",
    },
    contacts: [{ name: "Lucas Brunner", salutation: "mr", isBillingContact: true }],
    projects: [
      {
        name: "KI-Chatbot- und RAG-System",
        status: "active",
        billableDefault: true,
        invoiceTitleDe: "Weiterentwicklung KI-Chatbot- und RAG-System",
        invoiceTitleEn: "Further development of the AI chatbot and RAG system",
        scopeNoteDe:
          "Weiterentwicklung und Erweiterung des integrierten KI-Chatbot- und RAG-Systems für den Shopify-Onlineshop (Konzeption, Entwicklung, Integration)",
        scopeNoteEn:
          "Further development and extension of the integrated AI chatbot and RAG system for the Shopify online shop (concept, development, integration)",
        closingNoteDe:
          "Die Leistungen betreffen die Erweiterung des mit Rechnung RE0002 abgeschlossenen Projekts und wurden bisher nicht abgerechnet.",
        closingNoteEn:
          "The services relate to the extension of the project completed with invoice RE0002 and have not been invoiced before.",
      },
    ],
  },
  {
    client: {
      name: "Kürschners Politikdatenbank",
      invoiceLanguage: "de",
      taxCase: "domestic",
      color: "#3ccf91",
    },
    contacts: [],
    projects: [{ name: "KÜ Chatbot-Pilot", status: "active", billableDefault: true }],
  },
  {
    client: {
      name: "MDK intern",
      invoiceLanguage: "de",
      taxCase: "domestic",
      color: "#7d8597",
      notes: "Interne Zeit, nicht abrechenbar: Akquise und Verwaltung.",
    },
    contacts: [],
    projects: [
      { name: "Akquise", status: "active", billableDefault: false },
      { name: "Verwaltung", status: "active", billableDefault: false },
    ],
  },
];

export type SeedReport = { created: string[]; existing: string[] };

/**
 * Creates what is missing and leaves everything else alone, so it can run
 * again after edits without overwriting them. Matches by name, ignoring case.
 */
export async function seedCrm(ctx: ServiceContext, data: SeedClient[] = SEED): Promise<SeedReport> {
  const report: SeedReport = { created: [], existing: [] };
  for (const spec of data) {
    const name = spec.client.name;
    const [found] = await ctx.db
      .select({ id: clients.id })
      .from(clients)
      .where(sql`lower(${clients.name}) = lower(${name})`);
    let clientId = found?.id;
    if (clientId) report.existing.push(`client ${name}`);
    else {
      clientId = (await createClient(ctx, spec.client)).id;
      report.created.push(`client ${name}`);
    }

    for (const contact of spec.contacts) {
      const [exists] = await ctx.db
        .select({ id: contacts.id })
        .from(contacts)
        .where(and(eq(contacts.clientId, clientId), sql`lower(${contacts.name}) = lower(${contact.name})`));
      if (exists) report.existing.push(`contact ${contact.name}`);
      else {
        await createContact(ctx, clientId, contact);
        report.created.push(`contact ${contact.name}`);
      }
    }

    for (const project of spec.projects) {
      const [exists] = await ctx.db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.clientId, clientId), sql`lower(${projects.name}) = lower(${project.name})`));
      if (exists) report.existing.push(`project ${project.name}`);
      else {
        await createProject(ctx, { ...project, clientId });
        report.created.push(`project ${project.name}`);
      }
    }
  }
  return report;
}
