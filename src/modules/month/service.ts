import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db, DbOrTx } from "@/db/client";
import { AiError, createAiClient, effectiveModel, type AiErrorReason } from "@/lib/ai";
import { writeAudit } from "@/lib/audit";
import type { Decimal } from "@/lib/decimal";
import { LANGUAGES, type Language } from "@/lib/languages";
import { isUniqueViolation, ServiceError, type ServiceContext } from "@/lib/service";
import { getSettings, type Settings } from "@/lib/settings";
import { resolveTemplates } from "@/lib/templates";
import { addPeriods, isPeriod, periodRange, type Period, type PlainDate } from "@/lib/time-zone";
import type { RoundingRule, TaxCase } from "@/modules/crm/constants";
import { clients, contacts, projects, type Client, type Project } from "@/modules/crm/schema";
import { effectiveColor, effectiveRate } from "@/modules/crm/service";
import { timeEntries, type TimeEntry } from "@/modules/time/schema";
import { findOverlaps } from "@/modules/time/service";
import { buildBricks, findBrick, invoiceDateFor, type BrickContact, type BrickInputs, type BrickPosition } from "./bricks";
import { invoiceTotals, lineNet, minutesToQuantity, roundBilledMinutes, sumDecimals, type InvoiceTotals } from "./calc";
import { BRICK_KEYS, brickId, isEditableBrick, type BrickRef, type InvoiceBrick, type InvoiceKitStatus } from "./constants";
import { createDescriptionWriter, type DescriptionResult, type DescriptionWriter } from "./describe";
import { invoiceKits, monthReports, type InvoiceKit, type MonthReport } from "./schema";

export type { DescriptionWriter } from "./describe";

/**
 * Month-end: the hours summary, the checks and one invoice kit per client.
 *
 * Hours and amounts are always computed from the entries; the kit's
 * computed and fixed bricks are rebuilt from the current data whenever a kit
 * is read, so they follow every change to entries, rates and templates. What
 * is stored: AI texts, edits, the chosen language and, once a kit is marked
 * as invoiced, the whole kit as it was invoiced. Every change writes an
 * audit_log row.
 */

// --- Month entries -------------------------------------------------------------------

type MonthEntry = TimeEntry & {
  minutes: number;
  project: Project | null;
  client: Client | null;
};

const isFinished = or(isNull(timeEntries.startedAt), isNotNull(timeEntries.endedAt));

async function loadEntries(db: DbOrTx, period: Period, clientId?: string): Promise<MonthEntry[]> {
  const { from, to } = periodRange(period);
  const rows = await db
    .select({ entry: timeEntries, project: projects, client: clients })
    .from(timeEntries)
    .leftJoin(projects, eq(timeEntries.projectId, projects.id))
    .leftJoin(clients, eq(projects.clientId, clients.id))
    .where(
      and(
        isFinished,
        gte(timeEntries.localDate, from),
        lte(timeEntries.localDate, to),
        clientId ? eq(projects.clientId, clientId) : undefined,
      ),
    )
    .orderBy(asc(timeEntries.localDate), sql`${timeEntries.startedAt} asc nulls last`, asc(timeEntries.createdAt));
  return rows.map(({ entry, project, client }) => ({
    ...entry,
    minutes: entry.durationMinutes ?? 0,
    project,
    client: project ? client : null,
  }));
}

const isBillable = (e: MonthEntry): e is MonthEntry & { project: Project; client: Client } =>
  e.billable && e.project !== null && e.client !== null;

// --- Billing per client ------------------------------------------------------------------

export type PositionEntry = {
  id: string;
  date: PlainDate;
  description: string;
  minutes: number;
};

/** One invoice position: the billable hours of one project in the month. */
export type Position = BrickPosition & {
  projectName: string;
  color: string;
  entries: PositionEntry[];
  /** Exact sum of the billable entries. */
  trackedMinutes: number;
  /** After the client's rounding rule, applied once per project and month. */
  billedMinutes: number;
  net: Decimal | null;
};

export type ClientBilling = {
  clientId: string;
  clientName: string;
  clientColor: string;
  customerNumber: string | null;
  taxCase: TaxCase;
  invoiceLanguage: Language;
  roundingRule: RoundingRule;
  paymentTermDays: number;
  vatRatePercent: Decimal;
  positions: Position[];
  trackedMinutes: number;
  billedMinutes: number;
  /** Null while a project has no rate. Once invoiced: the invoice's totals, which no longer follow rates. */
  totals: InvoiceTotals | null;
  missingRate: boolean;
  /** Set once the client's kit for the month is invoiced. */
  invoiceNumber: string | null;
};

function billingFor(client: Client, entries: MonthEntry[], settings: Settings): ClientBilling {
  const roundingRule = client.roundingRule ?? settings["invoicing.roundingRule"];
  const vatRatePercent = client.taxCase === "domestic" ? settings["invoicing.vatRatePercent"] : "0";
  const byProject = new Map<string, { project: Project; entries: MonthEntry[] }>();
  for (const entry of entries) {
    if (!isBillable(entry) || entry.client.id !== client.id) continue;
    const group = byProject.get(entry.project.id) ?? {
      project: entry.project,
      entries: [],
    };
    group.entries.push(entry);
    byProject.set(entry.project.id, group);
  }
  const positions: Position[] = [...byProject.values()]
    .toSorted((a, b) => a.project.name.localeCompare(b.project.name, "de"))
    .map(({ project, entries: projectEntries }) => {
      const trackedMinutes = projectEntries.reduce((sum, e) => sum + e.minutes, 0);
      const billedMinutes = roundBilledMinutes(trackedMinutes, roundingRule);
      const quantity = minutesToQuantity(billedMinutes);
      const rate = effectiveRate(project, client);
      return {
        projectId: project.id,
        projectName: project.name,
        color: effectiveColor(project, client),
        title: {
          de: project.invoiceTitleDe ?? project.name,
          en: project.invoiceTitleEn ?? project.name,
        },
        scopeNote: { de: project.scopeNoteDe, en: project.scopeNoteEn },
        closingNote: { de: project.closingNoteDe, en: project.closingNoteEn },
        entries: projectEntries.map((e) => ({
          id: e.id,
          date: e.localDate,
          description: e.description,
          minutes: e.minutes,
        })),
        trackedMinutes,
        billedMinutes,
        quantity,
        rate,
        vatRatePercent,
        net: rate ? lineNet(quantity, rate) : null,
      };
    });
  const missingRate = positions.some((p) => p.rate === null);
  return {
    clientId: client.id,
    clientName: client.name,
    clientColor: client.color,
    customerNumber: client.customerNumber,
    taxCase: client.taxCase,
    invoiceLanguage: client.invoiceLanguage,
    roundingRule,
    paymentTermDays: client.paymentTermDays ?? settings["invoicing.paymentTermDays"],
    vatRatePercent,
    positions,
    trackedMinutes: positions.reduce((sum, p) => sum + p.trackedMinutes, 0),
    billedMinutes: positions.reduce((sum, p) => sum + p.billedMinutes, 0),
    totals: missingRate || positions.length === 0 ? null : invoiceTotals(positions.map((p) => ({ net: p.net!, vatRatePercent }))),
    missingRate,
    invoiceNumber: null,
  };
}

type InvoicedTotals = Map<string, { invoiceNumber: string; totals: InvoiceTotals }>;

/** The totals of the month's invoiced kits by client, as they were invoiced. */
async function invoicedTotals(db: DbOrTx, period: Period): Promise<InvoicedTotals> {
  const rows = await db
    .select()
    .from(invoiceKits)
    .where(and(eq(invoiceKits.period, period), eq(invoiceKits.status, "invoiced")));
  const totals: InvoicedTotals = new Map();
  for (const kit of rows) {
    if (!kit.invoiceNumber || !kit.totalNet || !kit.totalVat || !kit.totalGross) continue;
    totals.set(kit.clientId, {
      invoiceNumber: kit.invoiceNumber,
      totals: {
        net: kit.totalNet,
        vat: kit.totalVat,
        gross: kit.totalGross,
        byRate: [],
      },
    });
  }
  return totals;
}

// --- Summary ---------------------------------------------------------------------------

export type NonBillableRow = {
  projectId: string | null;
  projectName: string | null;
  clientName: string | null;
  color: string | null;
  minutes: number;
  entries: number;
};

export type MonthSummary = {
  period: Period;
  from: PlainDate;
  to: PlainDate;
  /** Clients with billable hours, by name. */
  clients: ClientBilling[];
  /** Non-billable hours and hours without a project, listed below the table. */
  nonBillable: NonBillableRow[];
  totals: {
    trackedMinutes: number;
    billedMinutes: number;
    nonBillableMinutes: number;
    net: Decimal;
    vat: Decimal;
    gross: Decimal;
    /** False while a client's amounts are missing because of a missing rate. */
    complete: boolean;
  };
};

function summarize(
  period: Period,
  entries: MonthEntry[],
  settings: Settings,
  invoiced: InvoicedTotals = new Map(),
): MonthSummary {
  const billableClients = new Map<string, Client>();
  for (const entry of entries) if (isBillable(entry)) billableClients.set(entry.client.id, entry.client);
  const clientRows = [...billableClients.values()]
    .toSorted((a, b) => a.name.localeCompare(b.name, "de"))
    .map((client) => {
      const billing = billingFor(client, entries, settings);
      const invoice = invoiced.get(client.id);
      return invoice
        ? {
            ...billing,
            totals: invoice.totals,
            missingRate: false,
            invoiceNumber: invoice.invoiceNumber,
          }
        : billing;
    });

  const nonBillable = new Map<string, NonBillableRow>();
  for (const entry of entries) {
    if (isBillable(entry)) continue;
    const key = entry.project?.id ?? "";
    const row = nonBillable.get(key) ?? {
      projectId: entry.project?.id ?? null,
      projectName: entry.project?.name ?? null,
      clientName: entry.client?.name ?? null,
      color: entry.project && entry.client ? effectiveColor(entry.project, entry.client) : null,
      minutes: 0,
      entries: 0,
    };
    row.minutes += entry.minutes;
    row.entries += 1;
    nonBillable.set(key, row);
  }
  const nonBillableRows = [...nonBillable.values()].toSorted(
    (a, b) =>
      Number(a.projectId === null) - Number(b.projectId === null) ||
      (a.clientName ?? "").localeCompare(b.clientName ?? "", "de") ||
      (a.projectName ?? "").localeCompare(b.projectName ?? "", "de"),
  );

  const complete = clientRows.every((c) => c.totals !== null);
  const withTotals = clientRows.filter((c) => c.totals !== null).map((c) => c.totals!);
  const { from, to } = periodRange(period);
  return {
    period,
    from,
    to,
    clients: clientRows,
    nonBillable: nonBillableRows,
    totals: {
      trackedMinutes: clientRows.reduce((sum, c) => sum + c.trackedMinutes, 0),
      billedMinutes: clientRows.reduce((sum, c) => sum + c.billedMinutes, 0),
      nonBillableMinutes: nonBillableRows.reduce((sum, r) => sum + r.minutes, 0),
      net: sumDecimals(withTotals.map((t) => t.net)),
      vat: sumDecimals(withTotals.map((t) => t.vat)),
      gross: sumDecimals(withTotals.map((t) => t.gross)),
      complete,
    },
  };
}

// --- Checks ----------------------------------------------------------------------------

export type CheckEntry = {
  id: string;
  date: PlainDate;
  description: string;
  minutes: number;
  projectName: string | null;
  clientName: string | null;
};

export type MonthChecks = {
  runningTimer: {
    id: string;
    date: PlainDate;
    description: string;
    startedAt: Date;
    projectName: string | null;
  } | null;
  noProject: CheckEntry[];
  noDescription: CheckEntry[];
  overlaps: CheckEntry[];
  missingRate: {
    projectId: string;
    projectName: string;
    clientId: string;
    clientName: string;
  }[];
};

export function issueCount(checks: MonthChecks): number {
  return (
    (checks.runningTimer ? 1 : 0) +
    checks.noProject.length +
    checks.noDescription.length +
    checks.overlaps.length +
    checks.missingRate.length
  );
}

function checkEntry(e: MonthEntry): CheckEntry {
  return {
    id: e.id,
    date: e.localDate,
    description: e.description,
    minutes: e.minutes,
    projectName: e.project?.name ?? null,
    clientName: e.client?.name ?? null,
  };
}

async function runningTimerIn(db: DbOrTx, period: Period): Promise<MonthChecks["runningTimer"]> {
  const { from, to } = periodRange(period);
  const [row] = await db
    .select({ entry: timeEntries, projectName: projects.name })
    .from(timeEntries)
    .leftJoin(projects, eq(timeEntries.projectId, projects.id))
    .where(
      and(
        isNotNull(timeEntries.startedAt),
        isNull(timeEntries.endedAt),
        gte(timeEntries.localDate, from),
        lte(timeEntries.localDate, to),
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    id: row.entry.id,
    date: row.entry.localDate,
    description: row.entry.description,
    startedAt: row.entry.startedAt!,
    projectName: row.projectName,
  };
}

function checksFor(entries: MonthEntry[], summary: MonthSummary, runningTimer: MonthChecks["runningTimer"]): MonthChecks {
  const overlapping = findOverlaps(entries);
  return {
    runningTimer,
    noProject: entries.filter((e) => !e.project).map(checkEntry),
    noDescription: entries.filter((e) => !e.description.trim()).map(checkEntry),
    overlaps: entries.filter((e) => overlapping.has(e.id)).map(checkEntry),
    missingRate: summary.clients
      .filter((c) => c.invoiceNumber === null)
      .flatMap((c) =>
        c.positions
          .filter((p) => p.rate === null)
          .map((p) => ({
            projectId: p.projectId,
            projectName: p.projectName,
            clientId: c.clientId,
            clientName: c.clientName,
          })),
      ),
  };
}

// --- Kits ------------------------------------------------------------------------------

export type KitView = {
  id: string;
  clientId: string;
  clientName: string;
  clientColor: string;
  period: Period;
  language: Language;
  status: InvoiceKitStatus;
  stale: boolean;
  invoiceNumber: string | null;
  lexwareInvoiceId: string | null;
  /** Only domestic clients get a Lexware draft for now. */
  taxCase: TaxCase;
  /** The client is linked to its Lexware contact. */
  lexwareContact: boolean;
  /** The Lexware invoice as last seen, once a draft exists. */
  lexware: LexwareState | null;
  generatedAt: Date | null;
  invoicedAt: Date | null;
  /** Both languages, in form order. */
  bricks: InvoiceBrick[];
  /** The positions with their entries, for review beside the descriptions. */
  positions: Position[];
  totals: { net: Decimal; vat: Decimal; gross: Decimal } | null;
  missingRate: boolean;
};

export type LexwareState = {
  invoiceId: string;
  status: string | null;
  net: Decimal | null;
  gross: Decimal | null;
  openAmount: Decimal | null;
  paidAt: Date | null;
  checkedAt: Date | null;
};

function lexwareState(kit: InvoiceKit): LexwareState | null {
  if (!kit.lexwareInvoiceId) return null;
  return {
    invoiceId: kit.lexwareInvoiceId,
    status: kit.lexwareStatus,
    net: kit.lexwareNet,
    gross: kit.lexwareGross,
    openAmount: kit.lexwareOpenAmount,
    paidAt: kit.lexwarePaidAt,
    checkedAt: kit.lexwareCheckedAt,
  };
}

/** The Lexware columns of a kit without an invoice there. */
export const NO_LEXWARE_INVOICE = {
  lexwareInvoiceId: null,
  lexwareStatus: null,
  lexwareNet: null,
  lexwareGross: null,
  lexwareOpenAmount: null,
  lexwarePaidAt: null,
  lexwareCheckedAt: null,
} as const;

type KitData = {
  client: Client;
  contact: BrickContact;
  billing: ClientBilling;
  settings: Settings;
};

async function billingContact(db: DbOrTx, clientId: string): Promise<BrickContact> {
  const [contact] = await db
    .select({ name: contacts.name, salutation: contacts.salutation })
    .from(contacts)
    .where(and(eq(contacts.clientId, clientId), eq(contacts.isBillingContact, true)));
  return contact ?? null;
}

async function brickInputs(db: DbOrTx, data: KitData, period: Period, invoiceNumber: string | null): Promise<BrickInputs> {
  const { client, billing, settings } = data;
  const templates = await resolveTemplates(db, {
    clientId: client.id,
    projectIds: billing.positions.map((p) => p.projectId),
  });
  return {
    period,
    client: {
      name: client.name,
      customerNumber: client.customerNumber,
      taxCase: client.taxCase,
    },
    contact: data.contact,
    positions: billing.positions,
    totals: billing.totals,
    invoiceDate: invoiceDateFor(period, settings["invoicing.invoiceDate"]),
    paymentTermDays: billing.paymentTermDays,
    unitLabel: {
      de: settings["invoicing.unitLabelDe"],
      en: settings["invoicing.unitLabelEn"],
    },
    templates,
    invoiceNumber,
  };
}

/** Ready: complete amounts, current, and every position has a description. */
function statusFor(bricks: InvoiceBrick[], billing: ClientBilling, language: Language, stale: boolean): InvoiceKitStatus {
  if (stale || billing.missingRate || billing.positions.length === 0) return "draft";
  const described = bricks
    .filter((b) => b.key === "positionDescription" && b.language === language)
    .every((b) => b.text.trim().length > 0);
  return described ? "ready" : "draft";
}

function totalsColumns(totals: InvoiceTotals | null) {
  return {
    totalNet: totals?.net ?? null,
    totalVat: totals?.vat ?? null,
    totalGross: totals?.gross ?? null,
  };
}

async function deriveKit(db: DbOrTx, kit: InvoiceKit, data: KitData): Promise<KitView> {
  const base = {
    id: kit.id,
    clientId: kit.clientId,
    clientName: data.client.name,
    clientColor: data.client.color,
    period: kit.period,
    language: kit.language,
    status: kit.status,
    stale: kit.stale,
    invoiceNumber: kit.invoiceNumber,
    lexwareInvoiceId: kit.lexwareInvoiceId,
    taxCase: data.client.taxCase,
    lexwareContact: Boolean(data.client.lexwareContactId),
    lexware: lexwareState(kit),
    generatedAt: kit.generatedAt,
    invoicedAt: kit.invoicedAt,
    positions: data.billing.positions,
    missingRate: data.billing.missingRate,
  };
  if (kit.status === "invoiced") {
    const totals =
      kit.totalNet && kit.totalVat && kit.totalGross ? { net: kit.totalNet, vat: kit.totalVat, gross: kit.totalGross } : null;
    return { ...base, bricks: kit.bricks, totals, missingRate: false };
  }
  const inputs = await brickInputs(db, data, kit.period, kit.invoiceNumber);
  const bricks = buildBricks(inputs, kit.bricks);
  const totals = data.billing.totals;
  return {
    ...base,
    bricks,
    totals: totals ? { net: totals.net, vat: totals.vat, gross: totals.gross } : null,
  };
}

async function lockKit(tx: DbOrTx, kitId: string): Promise<InvoiceKit> {
  if (!z.uuid().safeParse(kitId).success) throw new ServiceError("NOT_FOUND");
  const [kit] = await tx.select().from(invoiceKits).where(eq(invoiceKits.id, kitId)).for("update");
  if (!kit) throw new ServiceError("NOT_FOUND");
  return kit;
}

async function loadClient(db: DbOrTx, clientId: string): Promise<Client> {
  if (!z.uuid().safeParse(clientId).success) throw new ServiceError("NOT_FOUND");
  const [client] = await db.select().from(clients).where(eq(clients.id, clientId));
  if (!client) throw new ServiceError("NOT_FOUND");
  return client;
}

async function kitData(db: DbOrTx, client: Client, period: Period, settings?: Settings): Promise<KitData> {
  const resolvedSettings = settings ?? (await getSettings(db));
  const [entries, contact] = await Promise.all([loadEntries(db, period, client.id), billingContact(db, client.id)]);
  return {
    client,
    contact,
    billing: billingFor(client, entries, resolvedSettings),
    settings: resolvedSettings,
  };
}

function assertPeriod(period: string): asserts period is Period {
  if (!isPeriod(period)) throw new ServiceError("VALIDATION", "Invalid period", { field: "period" });
}

function requireBillable(billing: ClientBilling): void {
  if (billing.positions.length === 0) {
    throw new ServiceError("VALIDATION", "No billable hours in this month", {
      details: { reason: "noBillableHours" },
    });
  }
  if (billing.missingRate) {
    throw new ServiceError("VALIDATION", "A project has no hourly rate", {
      details: { reason: "missingRate" },
    });
  }
}

async function writeReport(
  tx: DbOrTx,
  period: Period,
  values: Partial<Pick<MonthReport, "generatedAt" | "emailedAt" | "snapshot" | "status">>,
  now: Date,
) {
  await tx
    .insert(monthReports)
    .values({ period, ...values, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: monthReports.period,
      set: { ...values, updatedAt: now },
    });
}

/** Closed once every kit of the month is invoiced; otherwise sent or open. Also used by the month-end job. */
export async function refreshReportStatus(tx: DbOrTx, period: Period, now: Date): Promise<void> {
  const kits = await tx.select({ status: invoiceKits.status }).from(invoiceKits).where(eq(invoiceKits.period, period));
  const [report] = await tx.select().from(monthReports).where(eq(monthReports.period, period));
  const closed = kits.length > 0 && kits.every((k) => k.status === "invoiced");
  const status = closed ? "closed" : report?.emailedAt ? "sent" : "open";
  if (!report) {
    if (closed) await writeReport(tx, period, { status }, now);
    return;
  }
  if (report.status !== status) {
    await tx.update(monthReports).set({ status, updatedAt: now }).where(eq(monthReports.id, report.id));
  }
}

// --- AI descriptions ---------------------------------------------------------------------

/** The writer from the settings and the environment, or null when no key or model is set. */
export function descriptionWriterFor(settings: Settings): DescriptionWriter | null {
  const ai = createAiClient(effectiveModel(settings["ai.model"]));
  return ai ? createDescriptionWriter(ai) : null;
}

type WriteResults = Map<string, DescriptionResult | AiError>;

/** Last month's final description per project, the style reference. */
async function previousDescriptions(db: DbOrTx, clientId: string, period: Period): Promise<Map<string, string>> {
  const [kit] = await db
    .select({ bricks: invoiceKits.bricks })
    .from(invoiceKits)
    .where(and(eq(invoiceKits.clientId, clientId), eq(invoiceKits.period, addPeriods(period, -1))));
  const texts = new Map<string, string>();
  for (const brick of kit?.bricks ?? []) {
    if (brick.key === "positionDescription" && brick.language === "de" && brick.projectId && brick.text.trim()) {
      texts.set(brick.projectId, brick.text);
    }
  }
  return texts;
}

/** One AI call per position, in parallel. Failures are returned, not thrown. */
async function writeDescriptions(
  db: DbOrTx,
  writer: DescriptionWriter,
  data: KitData,
  period: Period,
  positions: Position[],
): Promise<WriteResults> {
  const previous = await previousDescriptions(db, data.client.id, period);
  const results = await Promise.all(
    positions.map(async (position): Promise<[string, DescriptionResult | AiError]> => {
      try {
        const result = await writer({
          period,
          projectTitle: position.title.de,
          scopeNote: position.scopeNote.de,
          styleReference: previous.get(position.projectId) ?? position.scopeNote.de,
          styleNotes: data.settings["ai.styleNotes"],
          entries: position.entries.map((e) => ({
            description: e.description,
            minutes: e.minutes,
          })),
        });
        return [position.projectId, result];
      } catch (error) {
        console.error(`AI description for project ${position.projectId} failed`, error);
        return [position.projectId, error instanceof AiError ? error : new AiError("failed", String(error))];
      }
    }),
  );
  return new Map(results);
}

function descriptionLocked(bricks: InvoiceBrick[], projectId: string): boolean {
  return LANGUAGES.every((language) => findBrick(bricks, { key: "positionDescription", language, projectId })?.locked);
}

/** Stored bricks with new AI descriptions applied, except where a description is locked. */
function withDescriptions(stored: InvoiceBrick[], results: WriteResults): InvoiceBrick[] {
  const next = [...stored];
  for (const [projectId, result] of results) {
    if (result instanceof AiError) continue;
    for (const language of LANGUAGES) {
      const ref: BrickRef = { key: "positionDescription", language, projectId };
      const index = next.findIndex((b) => brickId(b) === brickId(ref));
      if (index >= 0 && next[index]!.locked) continue;
      const brick: InvoiceBrick = {
        ...ref,
        projectId,
        text: "",
        source: "ai",
        locked: false,
        focus: result[language],
      };
      if (index >= 0) next[index] = brick;
      else next.push(brick);
    }
  }
  return next;
}

export type AiOutcome = {
  written: number;
  failed: number;
  /** Why no AI text was written, when none was. */
  skipped?: "disabled" | "not_configured";
  reasons: AiErrorReason[];
};

function outcome(results: WriteResults, skipped?: AiOutcome["skipped"]): AiOutcome {
  const values = [...results.values()];
  const errors = values.filter((v): v is AiError => v instanceof AiError);
  return {
    written: values.length - errors.length,
    failed: errors.length,
    skipped,
    reasons: [...new Set(errors.map((e) => e.reason))],
  };
}

export type GenerateOptions = {
  /** The AI writer; null for none. Defaults to the one from settings and environment. */
  writer?: DescriptionWriter | null;
};

export type GenerateResult = { kitId: string; created: boolean; ai: AiOutcome };

/**
 * Generates a client's kit for a month, or regenerates it: AI descriptions
 * are written anew for every position whose description is not locked (if
 * automatic descriptions are on), everything else is rebuilt from the data.
 * Edited bricks stay. An invoiced kit cannot be regenerated.
 */
export async function generateKit(
  ctx: ServiceContext,
  clientId: string,
  period: string,
  options: GenerateOptions = {},
): Promise<GenerateResult> {
  assertPeriod(period);
  const settings = await getSettings(ctx.db);
  const client = await loadClient(ctx.db, clientId);
  const data = await kitData(ctx.db, client, period, settings);
  requireBillable(data.billing);

  const [existing] = await ctx.db
    .select()
    .from(invoiceKits)
    .where(and(eq(invoiceKits.clientId, clientId), eq(invoiceKits.period, period)));
  if (existing?.status === "invoiced") throw new ServiceError("LOCKED");

  // AI calls take seconds: they run before the transaction, not inside it.
  let results: WriteResults = new Map();
  let skipped: AiOutcome["skipped"];
  if (!settings["ai.autoGenerate"]) skipped = "disabled";
  else {
    const writer = options.writer === undefined ? descriptionWriterFor(settings) : options.writer;
    if (!writer) skipped = "not_configured";
    else {
      const targets = data.billing.positions.filter((p) => !descriptionLocked(existing?.bricks ?? [], p.projectId));
      results = await writeDescriptions(ctx.db, writer, data, period, targets);
    }
  }
  const ai = outcome(results, skipped);
  const now = ctx.now();

  try {
    return await ctx.db.transaction(async (tx) => {
      let [kit] = await tx
        .select()
        .from(invoiceKits)
        .where(and(eq(invoiceKits.clientId, clientId), eq(invoiceKits.period, period)))
        .for("update");
      const created = !kit;
      if (!kit) {
        [kit] = await tx
          .insert(invoiceKits)
          .values({
            clientId,
            period,
            language: client.invoiceLanguage,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
      }
      if (kit!.status === "invoiced") throw new ServiceError("LOCKED");

      // Recomputed inside the transaction, so the stored amounts match the entries.
      const fresh = await kitData(tx, client, period, settings);
      requireBillable(fresh.billing);
      const stored = withDescriptions(kit!.bricks, results);
      const bricks = buildBricks(await brickInputs(tx, fresh, period, kit!.invoiceNumber), stored);
      await tx
        .update(invoiceKits)
        .set({
          bricks,
          ...totalsColumns(fresh.billing.totals),
          stale: false,
          status: statusFor(bricks, fresh.billing, kit!.language, false),
          generatedAt: now,
          updatedAt: now,
        })
        .where(eq(invoiceKits.id, kit!.id));
      await writeReport(tx, period, { generatedAt: now }, now);
      await refreshReportStatus(tx, period, now);
      await writeAudit(tx, ctx.actor, {
        action: created ? "create" : "regenerate",
        entity: "invoice_kit",
        entityId: kit!.id,
        payload: {
          clientId,
          period,
          totals: fresh.billing.totals && {
            net: fresh.billing.totals.net,
            gross: fresh.billing.totals.gross,
          },
          ai,
        },
      });
      return { kitId: kit!.id, created, ai };
    });
  } catch (error) {
    if (isUniqueViolation(error, "invoice_kits_client_period_unique"))
      throw new ServiceError("CONFLICT", "The kit was created at the same time");
    throw error;
  }
}

export type GenerateAllResult = {
  generated: {
    clientId: string;
    clientName: string;
    kitId: string;
    ai: AiOutcome;
  }[];
  skipped: {
    clientId: string;
    clientName: string;
    reason: "missingRate" | "exists";
  }[];
};

/**
 * Creates the missing kits of a month: one per client with billable hours.
 * Existing kits are left as they are; clients with a missing rate are
 * skipped and show up in the checks.
 */
export async function generateMissingKits(
  ctx: ServiceContext,
  period: string,
  options: GenerateOptions = {},
): Promise<GenerateAllResult> {
  assertPeriod(period);
  const settings = await getSettings(ctx.db);
  const summary = summarize(period, await loadEntries(ctx.db, period), settings);
  const existing = new Set(
    (await ctx.db.select({ clientId: invoiceKits.clientId }).from(invoiceKits).where(eq(invoiceKits.period, period))).map(
      (k) => k.clientId,
    ),
  );
  const result: GenerateAllResult = { generated: [], skipped: [] };
  for (const billing of summary.clients) {
    const who = { clientId: billing.clientId, clientName: billing.clientName };
    if (existing.has(billing.clientId)) result.skipped.push({ ...who, reason: "exists" });
    else if (billing.missingRate) result.skipped.push({ ...who, reason: "missingRate" });
    else {
      const generated = await generateKit(ctx, billing.clientId, period, options);
      result.generated.push({
        ...who,
        kitId: generated.kitId,
        ai: generated.ai,
      });
    }
  }
  return result;
}

/** Writes (or rewrites) one project's description with AI, whatever the automatic setting says. */
export async function writeProjectDescription(
  ctx: ServiceContext,
  kitId: string,
  projectId: string,
  options: GenerateOptions = {},
): Promise<void> {
  if (!z.uuid().safeParse(kitId).success || !z.uuid().safeParse(projectId).success) throw new ServiceError("NOT_FOUND");
  const [kit] = await ctx.db.select().from(invoiceKits).where(eq(invoiceKits.id, kitId));
  if (!kit) throw new ServiceError("NOT_FOUND");
  if (kit.status === "invoiced") throw new ServiceError("LOCKED");
  const settings = await getSettings(ctx.db);
  const data = await kitData(ctx.db, await loadClient(ctx.db, kit.clientId), kit.period, settings);
  const position = data.billing.positions.find((p) => p.projectId === projectId);
  if (!position) throw new ServiceError("NOT_FOUND");
  if (descriptionLocked(kit.bricks, projectId)) throw new ServiceError("LOCKED");

  const writer = options.writer === undefined ? descriptionWriterFor(settings) : options.writer;
  if (!writer) throw new ServiceError("AI_NOT_CONFIGURED");
  const results = await writeDescriptions(ctx.db, writer, data, kit.period, [position]);
  const result = results.get(projectId);
  if (result instanceof AiError) {
    throw new ServiceError(result.reason === "not_configured" ? "AI_NOT_CONFIGURED" : "AI_FAILED", result.message, {
      details: { reason: result.reason },
    });
  }

  const now = ctx.now();
  await ctx.db.transaction(async (tx) => {
    const locked = await lockKit(tx, kitId);
    if (locked.status === "invoiced") throw new ServiceError("LOCKED");
    const fresh = await kitData(tx, data.client, locked.period, settings);
    const bricks = buildBricks(
      await brickInputs(tx, fresh, locked.period, locked.invoiceNumber),
      withDescriptions(locked.bricks, results),
    );
    await tx
      .update(invoiceKits)
      .set({
        bricks,
        ...totalsColumns(fresh.billing.totals),
        status: statusFor(bricks, fresh.billing, locked.language, locked.stale),
        updatedAt: now,
      })
      .where(eq(invoiceKits.id, kitId));
    await writeAudit(tx, ctx.actor, {
      action: "write_description",
      entity: "invoice_kit",
      entityId: kitId,
      payload: { projectId, focus: result },
    });
  });
}

// --- Editing -----------------------------------------------------------------------------

export const brickRefInput = z.object({
  key: z.enum(BRICK_KEYS),
  language: z.enum(LANGUAGES),
  projectId: z.uuid().nullish(),
});
export type BrickRefInput = z.input<typeof brickRefInput>;

const brickText = z
  .string()
  .max(5000)
  .transform((t) => t.trim());

/** Runs a change on a kit that is not invoiced, with its current bricks; stores what the change returns. */
async function changeKit(
  ctx: ServiceContext,
  kitId: string,
  change: (
    kit: InvoiceKit,
    bricks: InvoiceBrick[],
  ) => {
    bricks: InvoiceBrick[];
    language?: Language;
    audit: { action: string; payload: unknown };
  } | null,
): Promise<void> {
  const now = ctx.now();
  await ctx.db.transaction(async (tx) => {
    const kit = await lockKit(tx, kitId);
    if (kit.status === "invoiced") throw new ServiceError("LOCKED");
    const data = await kitData(tx, await loadClient(tx, kit.clientId), kit.period);
    const inputs = await brickInputs(tx, data, kit.period, kit.invoiceNumber);
    const result = change(kit, buildBricks(inputs, kit.bricks));
    if (!result) return;
    const bricks = buildBricks(inputs, result.bricks);
    const language = result.language ?? kit.language;
    await tx
      .update(invoiceKits)
      .set({
        bricks,
        language,
        ...totalsColumns(data.billing.totals),
        status: statusFor(bricks, data.billing, language, kit.stale),
        updatedAt: now,
      })
      .where(eq(invoiceKits.id, kitId));
    await writeAudit(tx, ctx.actor, {
      action: result.audit.action,
      entity: "invoice_kit",
      entityId: kitId,
      payload: result.audit.payload,
    });
  });
}

/** Edits a brick in place. An edited brick is locked, so regenerating does not overwrite it. */
export async function updateBrick(ctx: ServiceContext, kitId: string, refInput: BrickRefInput, textInput: string): Promise<void> {
  const ref = brickRefInput.parse(refInput);
  const text = brickText.parse(textInput);
  if (!isEditableBrick(ref.key))
    throw new ServiceError("VALIDATION", "This brick is computed", {
      field: "key",
    });
  await changeKit(ctx, kitId, (_kit, bricks) => {
    const brick = findBrick(bricks, ref);
    if (!brick) throw new ServiceError("NOT_FOUND");
    if (brick.text === text) return null;
    const original = brick.source === "edited" ? brick.original : { text: brick.text, source: brick.source, focus: brick.focus };
    const edited: InvoiceBrick = {
      ...brick,
      text,
      source: "edited",
      locked: true,
      focus: undefined,
      original,
    };
    return {
      bricks: bricks.map((b) => (brickId(b) === brickId(brick) ? edited : b)),
      audit: {
        action: "edit_brick",
        payload: { ref, before: brick.text, after: text },
      },
    };
  });
}

/** Undoes an edit: the brick gets its generated text back and follows the data again. */
export async function resetBrick(ctx: ServiceContext, kitId: string, refInput: BrickRefInput): Promise<void> {
  const ref = brickRefInput.parse(refInput);
  await changeKit(ctx, kitId, (_kit, bricks) => {
    const brick = findBrick(bricks, ref);
    if (!brick) throw new ServiceError("NOT_FOUND");
    if (brick.source !== "edited") return null;
    const restored: InvoiceBrick = {
      ...brick,
      text: brick.original?.text ?? "",
      source: brick.original?.source ?? "fixed",
      focus: brick.original?.focus,
      locked: false,
      original: undefined,
    };
    return {
      bricks: bricks.map((b) => (brickId(b) === brickId(brick) ? restored : b)),
      audit: { action: "reset_brick", payload: { ref, before: brick.text } },
    };
  });
}

export async function setKitLanguage(ctx: ServiceContext, kitId: string, languageInput: string): Promise<void> {
  const language = z.enum(LANGUAGES).parse(languageInput);
  await changeKit(ctx, kitId, (kit, bricks) =>
    kit.language === language
      ? null
      : {
          bricks,
          language,
          audit: {
            action: "set_language",
            payload: { before: kit.language, after: language },
          },
        },
  );
}

// --- Invoicing ------------------------------------------------------------------------

export const invoiceNumberInput = z.string().trim().min(1).max(40);

/**
 * Step 4 of the workflow: the invoice number from Lexware. The kit is frozen
 * as it is now, marked invoiced, and its entries are billed and locked. The
 * client's non-billable entries of the month are locked too, so the month
 * cannot change underneath the invoice.
 */
export async function markKitInvoiced(
  ctx: ServiceContext,
  kitId: string,
  numberInput: string,
  { source = "manual" }: { source?: "manual" | "lexware" } = {},
): Promise<void> {
  const parsed = invoiceNumberInput.safeParse(numberInput);
  if (!parsed.success)
    throw new ServiceError("VALIDATION", "Invoice number required", {
      field: "invoiceNumber",
      details: { reason: "required" },
    });
  const invoiceNumber = parsed.data;
  const now = ctx.now();
  try {
    await ctx.db.transaction(async (tx) => {
      const kit = await lockKit(tx, kitId);
      if (kit.status === "invoiced") throw new ServiceError("LOCKED");
      const client = await loadClient(tx, kit.clientId);
      const data = await kitData(tx, client, kit.period);
      requireBillable(data.billing);

      // A timer still running in the month could add hours to it (it may not have a project yet).
      if (await runningTimerIn(tx, kit.period)) throw new ServiceError("TIMER_RUNNING", "A timer is running in this month");

      const bricks = buildBricks(await brickInputs(tx, data, kit.period, invoiceNumber), kit.bricks);
      const { from, to } = periodRange(kit.period);
      const clientProjectIds = tx.select({ id: projects.id }).from(projects).where(eq(projects.clientId, client.id));
      const locked = await tx
        .update(timeEntries)
        .set({
          locked: true,
          billed: sql`${timeEntries.billable}`,
          invoiceKitId: kit.id,
          updatedAt: now,
        })
        .where(
          and(
            isFinished,
            gte(timeEntries.localDate, from),
            lte(timeEntries.localDate, to),
            inArray(timeEntries.projectId, clientProjectIds),
          ),
        )
        .returning({ id: timeEntries.id, billable: timeEntries.billable });
      await tx
        .update(invoiceKits)
        .set({
          bricks,
          ...totalsColumns(data.billing.totals),
          status: "invoiced",
          stale: false,
          invoiceNumber,
          invoicedAt: now,
          updatedAt: now,
        })
        .where(eq(invoiceKits.id, kitId));
      await refreshReportStatus(tx, kit.period, now);
      await writeAudit(tx, ctx.actor, {
        action: "invoice",
        entity: "invoice_kit",
        entityId: kitId,
        payload: {
          invoiceNumber,
          source,
          totals: data.billing.totals && {
            net: data.billing.totals.net,
            vat: data.billing.totals.vat,
            gross: data.billing.totals.gross,
          },
          billedEntries: locked.filter((e) => e.billable).length,
          lockedEntries: locked.length,
        },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error, "invoice_kits_invoice_number_unique")) {
      throw new ServiceError("CONFLICT", "Invoice number already used", {
        field: "invoiceNumber",
      });
    }
    throw error;
  }
}

/**
 * Explicit undo of "invoiced", for a cancelled invoice: the entries are
 * unlocked and no longer billed, the kit follows the data again. Logged with
 * the number it had.
 */
export async function unlockKit(ctx: ServiceContext, kitId: string): Promise<void> {
  const now = ctx.now();
  await ctx.db.transaction(async (tx) => {
    const kit = await lockKit(tx, kitId);
    if (kit.status !== "invoiced") return;
    const unlocked = await tx
      .update(timeEntries)
      .set({ locked: false, billed: false, invoiceKitId: null, updatedAt: now })
      .where(eq(timeEntries.invoiceKitId, kit.id))
      .returning({ id: timeEntries.id });
    const data = await kitData(tx, await loadClient(tx, kit.clientId), kit.period);
    const bricks = buildBricks(await brickInputs(tx, data, kit.period, null), kit.bricks);
    await tx
      .update(invoiceKits)
      .set({
        bricks,
        ...totalsColumns(data.billing.totals),
        status: statusFor(bricks, data.billing, kit.language, false),
        stale: false,
        invoiceNumber: null,
        invoicedAt: null,
        ...NO_LEXWARE_INVOICE,
        updatedAt: now,
      })
      .where(eq(invoiceKits.id, kitId));
    await refreshReportStatus(tx, kit.period, now);
    await writeAudit(tx, ctx.actor, {
      action: "unlock",
      entity: "invoice_kit",
      entityId: kitId,
      payload: {
        invoiceNumber: kit.invoiceNumber,
        lexwareInvoiceId: kit.lexwareInvoiceId,
        unlockedEntries: unlocked.length,
      },
    });
  });
}

/** Discards a kit that is not invoiced. The entries stay as they are. */
export async function deleteKit(ctx: ServiceContext, kitId: string): Promise<void> {
  const now = ctx.now();
  await ctx.db.transaction(async (tx) => {
    const kit = await lockKit(tx, kitId);
    if (kit.status === "invoiced") throw new ServiceError("LOCKED");
    await tx.delete(invoiceKits).where(eq(invoiceKits.id, kitId));
    await refreshReportStatus(tx, kit.period, now);
    await writeAudit(tx, ctx.actor, {
      action: "delete",
      entity: "invoice_kit",
      entityId: kitId,
      payload: kit,
    });
  });
}

// --- Reading -----------------------------------------------------------------------------

export type MonthPage = {
  period: Period;
  summary: MonthSummary;
  checks: MonthChecks;
  kits: KitView[];
  /** Clients with billable hours and no kit yet. */
  withoutKit: ClientBilling[];
  report: MonthReport | null;
};

/** Everything the month page shows. */
export async function getMonth(db: Db, period: string): Promise<MonthPage> {
  assertPeriod(period);
  const settings = await getSettings(db);
  const [entries, runningTimer, kitRows, [report]] = await Promise.all([
    loadEntries(db, period),
    runningTimerIn(db, period),
    db
      .select({ kit: invoiceKits, client: clients })
      .from(invoiceKits)
      .innerJoin(clients, eq(invoiceKits.clientId, clients.id))
      .where(eq(invoiceKits.period, period))
      .orderBy(asc(sql`lower(${clients.name})`)),
    db.select().from(monthReports).where(eq(monthReports.period, period)),
  ]);
  const invoiced: InvoicedTotals = new Map();
  for (const { kit } of kitRows) {
    if (kit.status === "invoiced" && kit.invoiceNumber && kit.totalNet && kit.totalVat && kit.totalGross) {
      invoiced.set(kit.clientId, {
        invoiceNumber: kit.invoiceNumber,
        totals: {
          net: kit.totalNet,
          vat: kit.totalVat,
          gross: kit.totalGross,
          byRate: [],
        },
      });
    }
  }
  const summary = summarize(period, entries, settings, invoiced);
  const kits = await Promise.all(
    kitRows.map(async ({ kit, client }) =>
      deriveKit(db, kit, {
        client,
        contact: await billingContact(db, client.id),
        billing: summary.clients.find((c) => c.clientId === client.id) ?? billingFor(client, [], settings),
        settings,
      }),
    ),
  );
  const withKit = new Set(kitRows.map((r) => r.kit.clientId));
  return {
    period,
    summary,
    checks: checksFor(entries, summary, runningTimer),
    kits,
    withoutKit: summary.clients.filter((c) => !withKit.has(c.clientId)),
    report: report ?? null,
  };
}

/** One kit, as the month page shows it. */
export async function getKit(db: Db, kitId: string): Promise<KitView | null> {
  if (!z.uuid().safeParse(kitId).success) return null;
  const [kit] = await db.select().from(invoiceKits).where(eq(invoiceKits.id, kitId));
  if (!kit) return null;
  const data = await kitData(db, await loadClient(db, kit.clientId), kit.period);
  return deriveKit(db, kit, data);
}

export type MonthListItem = {
  period: Period;
  billableMinutes: number;
  totalMinutes: number;
  net: Decimal;
  kits: number;
  invoiced: number;
  stale: number;
  report: MonthReport | null;
};

/** The months with entries or kits, newest first, always including the current one. */
export async function listMonths(db: Db, currentPeriod: Period, limit = 18): Promise<MonthListItem[]> {
  const settings = await getSettings(db);
  const periodExpr = sql<string>`to_char(${timeEntries.localDate}, 'YYYY-MM')`;
  const [minuteRows, kitRows, reports] = await Promise.all([
    db
      .select({
        period: periodExpr,
        projectId: timeEntries.projectId,
        billable: timeEntries.billable,
        minutes: sql<number>`coalesce(sum(${timeEntries.durationMinutes}), 0)`.mapWith(Number),
      })
      .from(timeEntries)
      .where(isFinished)
      .groupBy(periodExpr, timeEntries.projectId, timeEntries.billable),
    db
      .select({
        period: invoiceKits.period,
        status: invoiceKits.status,
        stale: invoiceKits.stale,
      })
      .from(invoiceKits),
    db.select().from(monthReports),
  ]);
  const projectRows = await db
    .select({ project: projects, client: clients })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id));
  const projectsById = new Map(projectRows.map((r) => [r.project.id, r]));

  const months = new Map<Period, MonthListItem>();
  const month = (period: Period) => {
    let item = months.get(period);
    if (!item) {
      item = {
        period,
        billableMinutes: 0,
        totalMinutes: 0,
        net: "0.00",
        kits: 0,
        invoiced: 0,
        stale: 0,
        report: null,
      };
      months.set(period, item);
    }
    return item;
  };
  month(currentPeriod);
  for (const row of minuteRows) {
    const item = month(row.period);
    item.totalMinutes += row.minutes;
    const owner = row.projectId ? projectsById.get(row.projectId) : undefined;
    if (!row.billable || !owner) continue;
    item.billableMinutes += row.minutes;
    const rate = effectiveRate(owner.project, owner.client);
    if (rate) {
      const rule = owner.client.roundingRule ?? settings["invoicing.roundingRule"];
      item.net = sumDecimals([item.net, lineNet(minutesToQuantity(roundBilledMinutes(row.minutes, rule)), rate)]);
    }
  }
  for (const kit of kitRows) {
    const item = month(kit.period);
    item.kits += 1;
    if (kit.status === "invoiced") item.invoiced += 1;
    if (kit.stale) item.stale += 1;
  }
  for (const report of reports) month(report.period).report = report;
  return [...months.values()].toSorted((a, b) => b.period.localeCompare(a.period)).slice(0, limit);
}

export type ClientKitItem = Pick<
  InvoiceKit,
  | "id"
  | "period"
  | "status"
  | "stale"
  | "invoiceNumber"
  | "totalNet"
  | "totalGross"
  | "invoicedAt"
  | "lexwareInvoiceId"
  | "lexwareStatus"
  | "lexwarePaidAt"
>;

/** A client's kits, newest month first, for the client page. */
export async function listClientKits(db: Db, clientId: string): Promise<ClientKitItem[]> {
  if (!z.uuid().safeParse(clientId).success) return [];
  return db
    .select({
      id: invoiceKits.id,
      period: invoiceKits.period,
      status: invoiceKits.status,
      stale: invoiceKits.stale,
      invoiceNumber: invoiceKits.invoiceNumber,
      totalNet: invoiceKits.totalNet,
      totalGross: invoiceKits.totalGross,
      invoicedAt: invoiceKits.invoicedAt,
      lexwareInvoiceId: invoiceKits.lexwareInvoiceId,
      lexwareStatus: invoiceKits.lexwareStatus,
      lexwarePaidAt: invoiceKits.lexwarePaidAt,
    })
    .from(invoiceKits)
    .where(eq(invoiceKits.clientId, clientId))
    .orderBy(desc(invoiceKits.period));
}

/** The summary alone, for the month-end email and its snapshot. */
export async function getSummary(db: Db, period: string): Promise<{ summary: MonthSummary; checks: MonthChecks }> {
  assertPeriod(period);
  const settings = await getSettings(db);
  const [entries, runningTimer, invoiced] = await Promise.all([
    loadEntries(db, period),
    runningTimerIn(db, period),
    invoicedTotals(db, period),
  ]);
  const summary = summarize(period, entries, settings, invoiced);
  return { summary, checks: checksFor(entries, summary, runningTimer) };
}
