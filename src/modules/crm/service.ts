import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db, DbOrTx } from "@/db/client";
import { LANGUAGES } from "@/db/enums";
import { diff, writeAudit } from "@/lib/audit";
import type { Decimal } from "@/lib/decimal";
import { isForeignKeyViolation, isUniqueViolation, ServiceError, type ServiceContext } from "@/lib/service";
import {
  checkbox,
  hexColor,
  optionalDecimal,
  optionalEmail,
  optionalEnum,
  optionalHexColor,
  optionalInteger,
  optionalText,
  requiredText,
} from "@/lib/validation";
import {
  clients,
  contacts,
  PROJECT_STATUSES,
  projects,
  ROUNDING_RULES,
  SALUTATIONS,
  TAX_CASES,
  type Client,
  type Contact,
  type Project,
} from "./schema";

/**
 * CRM light: clients, their contacts and their projects. Exactly what time
 * tracking and invoicing need. Every change writes an audit_log row in the
 * same transaction.
 */

// --- Inputs ------------------------------------------------------------------

export const clientInput = z.object({
  /** Full legal name as it appears on invoices, e.g. "4motionsports GmbH". */
  name: requiredText(200),
  legalForm: optionalText(60),
  address: optionalText(1000),
  vatId: optionalText(40),
  customerNumber: optionalText(40),
  invoiceLanguage: z.enum(LANGUAGES),
  taxCase: z.enum(TAX_CASES),
  defaultHourlyRate: optionalDecimal({ max: "99999.99" }),
  paymentTermDays: optionalInteger(0, 365),
  roundingRule: optionalEnum(ROUNDING_RULES),
  color: hexColor,
  notes: optionalText(10_000),
});
export type ClientInput = z.input<typeof clientInput>;

export const contactInput = z.object({
  name: requiredText(200),
  salutation: z.enum(SALUTATIONS),
  email: optionalEmail,
  phone: optionalText(60),
  isBillingContact: checkbox,
});
export type ContactInput = z.input<typeof contactInput>;

export const projectInput = z.object({
  clientId: z.uuid(),
  name: requiredText(200),
  status: z.enum(PROJECT_STATUSES),
  /** Overrides the client's rate. Blank: the client's rate applies. */
  hourlyRate: optionalDecimal({ max: "99999.99" }),
  /** Blank: the client's colour applies. */
  color: optionalHexColor,
  billableDefault: checkbox,
  /** Total hours for the whole project. */
  budgetHours: optionalDecimal({ max: "999999.99", positive: true }),
  invoiceTitleDe: optionalText(300),
  invoiceTitleEn: optionalText(300),
  scopeNoteDe: optionalText(2000),
  scopeNoteEn: optionalText(2000),
  closingNoteDe: optionalText(2000),
  closingNoteEn: optionalText(2000),
});
export type ProjectInput = z.input<typeof projectInput>;

// --- Derived values ------------------------------------------------------------

/** The project's rate, else the client's default rate, else none. */
export function effectiveRate(
  project: Pick<Project, "hourlyRate">,
  client: Pick<Client, "defaultHourlyRate">,
): Decimal | null {
  return project.hourlyRate ?? client.defaultHourlyRate ?? null;
}

/** The project's colour, else the client's. */
export function effectiveColor(project: Pick<Project, "color">, client: Pick<Client, "color">): string {
  return project.color ?? client.color;
}

export { COLOR_PRESETS } from "./colors";

// --- Clients -------------------------------------------------------------------

/** Unique violations on clients as the CONFLICT the form shows at its field. */
export function clientConflict(error: unknown): unknown {
  if (isUniqueViolation(error, "clients_name_unique")) {
    return new ServiceError("CONFLICT", "A client with this name exists", { field: "name" });
  }
  if (isUniqueViolation(error, "clients_customer_number_unique")) {
    return new ServiceError("CONFLICT", "Customer number already used", { field: "customerNumber" });
  }
  return error;
}

export async function createClient(ctx: ServiceContext, input: ClientInput): Promise<Client> {
  const data = clientInput.parse(input);
  try {
    return await ctx.db.transaction(async (tx) => {
      const [client] = await tx
        .insert(clients)
        .values({ ...data, createdAt: ctx.now(), updatedAt: ctx.now() })
        .returning();
      await writeAudit(tx, ctx.actor, { action: "create", entity: "client", entityId: client!.id, payload: data });
      return client!;
    });
  } catch (error) {
    throw clientConflict(error);
  }
}

export async function updateClient(ctx: ServiceContext, id: string, input: ClientInput): Promise<Client> {
  const data = clientInput.parse(input);
  try {
    return await ctx.db.transaction(async (tx) => {
      const existing = await lockRow(tx, clients, id);
      const changes = diff(existing, data);
      if (!changes) return existing;
      const [client] = await tx
        .update(clients)
        .set({ ...data, updatedAt: ctx.now() })
        .where(eq(clients.id, id))
        .returning();
      await writeAudit(tx, ctx.actor, { action: "update", entity: "client", entityId: id, payload: changes });
      return client!;
    });
  } catch (error) {
    throw clientConflict(error);
  }
}

export async function setClientArchived(ctx: ServiceContext, id: string, archived: boolean): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const existing = await lockRow(tx, clients, id);
    if (existing.archived === archived) return;
    await tx.update(clients).set({ archived, updatedAt: ctx.now() }).where(eq(clients.id, id));
    await writeAudit(tx, ctx.actor, { action: archived ? "archive" : "unarchive", entity: "client", entityId: id });
  });
}

/** Only a client without projects can be deleted; otherwise archive it. Contacts go with it. */
export async function deleteClient(ctx: ServiceContext, id: string): Promise<void> {
  try {
    await ctx.db.transaction(async (tx) => {
      const existing = await lockRow(tx, clients, id);
      await tx.delete(clients).where(eq(clients.id, id));
      await writeAudit(tx, ctx.actor, { action: "delete", entity: "client", entityId: id, payload: existing });
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw new ServiceError("IN_USE", "The client still has projects");
    throw error;
  }
}

export type ClientListItem = Client & { activeProjects: number };

export async function listClients(db: Db, { includeArchived = false } = {}): Promise<ClientListItem[]> {
  const rows = await db
    .select({
      client: clients,
      activeProjects: sql<number>`count(${projects.id}) filter (where not ${projects.archived})`.mapWith(Number),
    })
    .from(clients)
    .leftJoin(projects, eq(projects.clientId, clients.id))
    .where(includeArchived ? undefined : eq(clients.archived, false))
    .groupBy(clients.id)
    .orderBy(asc(clients.archived), asc(sql`lower(${clients.name})`));
  return rows.map((r) => ({ ...r.client, activeProjects: r.activeProjects }));
}

export type ClientDetail = { client: Client; contacts: Contact[]; projects: Project[] };

export async function getClient(db: Db, id: string): Promise<ClientDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const [client] = await db.select().from(clients).where(eq(clients.id, id));
  if (!client) return null;
  const [contactRows, projectRows] = await Promise.all([
    db
      .select()
      .from(contacts)
      .where(eq(contacts.clientId, id))
      .orderBy(sql`${contacts.isBillingContact} desc`, asc(sql`lower(${contacts.name})`)),
    db
      .select()
      .from(projects)
      .where(eq(projects.clientId, id))
      .orderBy(asc(projects.archived), asc(sql`lower(${projects.name})`)),
  ]);
  return { client, contacts: contactRows, projects: projectRows };
}

// --- Contacts ------------------------------------------------------------------

async function clearBillingContact(tx: DbOrTx, clientId: string, exceptId?: string): Promise<void> {
  await tx
    .update(contacts)
    .set({ isBillingContact: false })
    .where(
      and(
        eq(contacts.clientId, clientId),
        eq(contacts.isBillingContact, true),
        exceptId ? ne(contacts.id, exceptId) : undefined,
      ),
    );
}

/** Marking a contact as billing contact moves the mark from the previous one. */
export async function createContact(ctx: ServiceContext, clientId: string, input: ContactInput): Promise<Contact> {
  const data = contactInput.parse(input);
  return ctx.db.transaction(async (tx) => {
    await lockRow(tx, clients, clientId);
    if (data.isBillingContact) await clearBillingContact(tx, clientId);
    const [contact] = await tx
      .insert(contacts)
      .values({ ...data, clientId, createdAt: ctx.now(), updatedAt: ctx.now() })
      .returning();
    await writeAudit(tx, ctx.actor, {
      action: "create",
      entity: "contact",
      entityId: contact!.id,
      payload: { clientId, ...data },
    });
    return contact!;
  });
}

export async function updateContact(ctx: ServiceContext, id: string, input: ContactInput): Promise<Contact> {
  const data = contactInput.parse(input);
  return ctx.db.transaction(async (tx) => {
    const existing = await lockRow(tx, contacts, id);
    const changes = diff(existing, data);
    if (!changes) return existing;
    if (data.isBillingContact && !existing.isBillingContact) await clearBillingContact(tx, existing.clientId, id);
    const [contact] = await tx
      .update(contacts)
      .set({ ...data, updatedAt: ctx.now() })
      .where(eq(contacts.id, id))
      .returning();
    await writeAudit(tx, ctx.actor, { action: "update", entity: "contact", entityId: id, payload: changes });
    return contact!;
  });
}

export async function deleteContact(ctx: ServiceContext, id: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const existing = await lockRow(tx, contacts, id);
    await tx.delete(contacts).where(eq(contacts.id, id));
    await writeAudit(tx, ctx.actor, { action: "delete", entity: "contact", entityId: id, payload: existing });
  });
}

// --- Projects ------------------------------------------------------------------

function projectConflict(error: unknown): unknown {
  if (isUniqueViolation(error, "projects_client_name_unique")) {
    return new ServiceError("CONFLICT", "The client already has a project with this name", { field: "name" });
  }
  if (isForeignKeyViolation(error)) {
    return new ServiceError("NOT_FOUND", "Client not found", { field: "clientId" });
  }
  return error;
}

export async function createProject(ctx: ServiceContext, input: ProjectInput): Promise<Project> {
  const data = projectInput.parse(input);
  try {
    return await ctx.db.transaction(async (tx) => {
      const [project] = await tx
        .insert(projects)
        .values({ ...data, createdAt: ctx.now(), updatedAt: ctx.now() })
        .returning();
      await writeAudit(tx, ctx.actor, { action: "create", entity: "project", entityId: project!.id, payload: data });
      return project!;
    });
  } catch (error) {
    throw projectConflict(error);
  }
}

export async function updateProject(ctx: ServiceContext, id: string, input: ProjectInput): Promise<Project> {
  const data = projectInput.parse(input);
  try {
    return await ctx.db.transaction(async (tx) => {
      const existing = await lockRow(tx, projects, id);
      const changes = diff(existing, data);
      if (!changes) return existing;
      const [project] = await tx
        .update(projects)
        .set({ ...data, updatedAt: ctx.now() })
        .where(eq(projects.id, id))
        .returning();
      await writeAudit(tx, ctx.actor, { action: "update", entity: "project", entityId: id, payload: changes });
      return project!;
    });
  } catch (error) {
    throw projectConflict(error);
  }
}

/** Archived projects disappear from the pickers and keep their entries. */
export async function setProjectArchived(ctx: ServiceContext, id: string, archived: boolean): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const existing = await lockRow(tx, projects, id);
    if (existing.archived === archived) return;
    await tx.update(projects).set({ archived, updatedAt: ctx.now() }).where(eq(projects.id, id));
    await writeAudit(tx, ctx.actor, { action: archived ? "archive" : "unarchive", entity: "project", entityId: id });
  });
}

/** Only a project without time entries can be deleted; otherwise archive it. */
export async function deleteProject(ctx: ServiceContext, id: string): Promise<void> {
  try {
    await ctx.db.transaction(async (tx) => {
      const existing = await lockRow(tx, projects, id);
      await tx.delete(projects).where(eq(projects.id, id));
      await writeAudit(tx, ctx.actor, { action: "delete", entity: "project", entityId: id, payload: existing });
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw new ServiceError("IN_USE", "The project has time entries");
    throw error;
  }
}

export type ProjectWithClient = Project & {
  client: Pick<Client, "id" | "name" | "color" | "defaultHourlyRate" | "archived">;
  /** Project rate, else client rate. */
  rate: Decimal | null;
  /** Project colour, else client colour. */
  displayColor: string;
};

function withClient(project: Project, client: ProjectWithClient["client"]): ProjectWithClient {
  return { ...project, client, rate: effectiveRate(project, client), displayColor: effectiveColor(project, client) };
}

const clientSummary = {
  id: clients.id,
  name: clients.name,
  color: clients.color,
  defaultHourlyRate: clients.defaultHourlyRate,
  archived: clients.archived,
};

export async function listProjects(
  db: Db,
  { includeArchived = false, clientId }: { includeArchived?: boolean; clientId?: string } = {},
): Promise<ProjectWithClient[]> {
  const rows = await db
    .select({ project: projects, client: clientSummary })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(
      and(
        includeArchived ? undefined : and(eq(projects.archived, false), eq(clients.archived, false)),
        clientId ? eq(projects.clientId, clientId) : undefined,
      ),
    )
    .orderBy(asc(sql`lower(${clients.name})`), asc(projects.archived), asc(sql`lower(${projects.name})`));
  return rows.map((r) => withClient(r.project, r.client));
}

export async function getProject(db: Db, id: string): Promise<ProjectWithClient | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const [row] = await db
    .select({ project: projects, client: clientSummary })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.id, id));
  return row ? withClient(row.project, row.client) : null;
}

export type ProjectOption = {
  id: string;
  name: string;
  color: string;
  billableDefault: boolean;
  archived: boolean;
};
export type ProjectOptionGroup = { clientId: string; clientName: string; clientColor: string; projects: ProjectOption[] };

/**
 * The project picker: active projects grouped by client, clients by name.
 * `include` keeps specific projects in the list even when archived, so an
 * entry on an archived project still shows its project.
 */
export async function projectOptions(db: Db, { include = [] }: { include?: (string | null)[] } = {}): Promise<ProjectOptionGroup[]> {
  const keep = include.filter((id): id is string => Boolean(id));
  const active = and(eq(projects.archived, false), eq(clients.archived, false));
  const rows = await db
    .select({ project: projects, client: clientSummary })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(keep.length > 0 ? or(active, inArray(projects.id, keep)) : active)
    .orderBy(asc(sql`lower(${clients.name})`), asc(sql`lower(${projects.name})`));

  const groups = new Map<string, ProjectOptionGroup>();
  for (const { project, client } of rows) {
    let group = groups.get(client.id);
    if (!group) {
      group = { clientId: client.id, clientName: client.name, clientColor: client.color, projects: [] };
      groups.set(client.id, group);
    }
    group.projects.push({
      id: project.id,
      name: project.name,
      color: effectiveColor(project, client),
      billableDefault: project.billableDefault,
      archived: project.archived || client.archived,
    });
  }
  return [...groups.values()];
}

// --- Helpers -------------------------------------------------------------------

type LockableTable = typeof clients | typeof contacts | typeof projects;

/** Reads a row for update, or throws NOT_FOUND. Ids that are not UUIDs are not found either. */
async function lockRow<T extends LockableTable>(tx: DbOrTx, table: T, id: string): Promise<T["$inferSelect"]> {
  if (!z.uuid().safeParse(id).success) throw new ServiceError("NOT_FOUND");
  const [row] = await tx.select().from(table as typeof clients).where(eq((table as typeof clients).id, id)).for("update");
  if (!row) throw new ServiceError("NOT_FOUND");
  return row as T["$inferSelect"];
}
