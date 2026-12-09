import { and, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { assertKitsOpen, markKitsStale } from "@/modules/month/stale";
import { parseCsv } from "@/lib/csv";
import { ServiceError, type ServiceContext } from "@/lib/service";
import { fromLocal, isPlainDate, type PlainDate } from "@/lib/time-zone";
import { clients, projects } from "@/modules/crm/schema";
import { COLOR_PRESETS } from "@/modules/crm/colors";
import { timeEntries } from "./schema";

/**
 * One-time import of Clockify's "Detailed report" CSV export.
 *
 * Clockify writes headers in the account's language and dates in the
 * account's format, so headers are matched by known English and German names
 * and the date order is detected from the file. Times are read as
 * Europe/Berlin. Start times are cut to the minute and durations rounded to
 * the nearest minute, so start, end and duration agree like for timer entries.
 * Rows that already exist (same start, duration and description) are skipped,
 * so importing the same file twice adds nothing.
 */

const MINUTE = 60_000;
const MAX_ROWS = 50_000;
/** About ten years of detailed reports; larger files are refused before parsing. */
export const MAX_FILE_CHARS = 10 * 1024 * 1024;

type Column = "project" | "client" | "description" | "task" | "billable" | "startDate" | "startTime" | "endDate" | "endTime" | "duration" | "durationDecimal";

const HEADERS: Record<Column, string[]> = {
  project: ["project", "projekt"],
  client: ["client", "kunde", "klient"],
  description: ["description", "beschreibung"],
  task: ["task", "aufgabe"],
  billable: ["billable", "abrechenbar", "fakturierbar"],
  startDate: ["start date", "startdatum", "start datum", "date", "datum"],
  startTime: ["start time", "startzeit", "start zeit", "beginn"],
  endDate: ["end date", "enddatum", "end datum"],
  endTime: ["end time", "endzeit", "end zeit", "ende"],
  duration: ["duration (h)", "dauer (h)", "duration", "dauer"],
  durationDecimal: ["duration (decimal)", "dauer (dezimal)", "dauer (decimal)"],
};

const normalizeHeader = (h: string) => h.replace(/^﻿/, "").trim().toLowerCase().replace(/\s+/g, " ");

export const DATE_ORDERS = ["ymd", "dmy", "mdy"] as const;
export type DateOrder = (typeof DATE_ORDERS)[number];

export type ClockifyRow = {
  line: number;
  client: string;
  project: string;
  description: string;
  billable: boolean | null;
  date: PlainDate;
  /** Start cut to the minute; null for entries without a start time. */
  startedAt: Date | null;
  durationMinutes: number;
};

export type RowError = { line: number; reason: "date" | "time" | "duration" };

export type ParsedClockify = {
  rows: ClockifyRow[];
  errors: RowError[];
  dateOrder: DateOrder;
  /** True when every date fits both day-first and month-first, e.g. 03/12/2026. */
  dateOrderAmbiguous: boolean;
};

function parseDateWith(value: string, order: DateOrder): PlainDate | null {
  const s = value.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const other = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  let y: string, m: string, d: string;
  if (iso) [y, m, d] = [iso[1]!, iso[2]!, iso[3]!];
  else if (other) {
    if (order === "mdy") [m, d, y] = [other[1]!, other[2]!, other[3]!];
    else [d, m, y] = [other[1]!, other[2]!, other[3]!];
  } else return null;
  const date = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isPlainDate(date) ? date : null;
}

/** Day-first unless a slash date proves month-first; dotted dates are always day-first. */
function detectDateOrder(values: string[]): { order: DateOrder; ambiguous: boolean } {
  const slashed = values.map((v) => /^(\d{1,2})\/(\d{1,2})\/\d{4}$/.exec(v.trim())).filter((m) => m !== null);
  if (slashed.length === 0) return { order: "dmy", ambiguous: false };
  if (slashed.some((m) => Number(m[1]) > 12)) return { order: "dmy", ambiguous: false };
  if (slashed.some((m) => Number(m[2]) > 12)) return { order: "mdy", ambiguous: false };
  // Clockify's English default is month first.
  return { order: "mdy", ambiguous: true };
}

/** "09:00", "09:00:00", "9:00 AM", "9:00:15 pm" → seconds after midnight. */
function parseClockTime(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i.exec(value.trim());
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2]);
  const seconds = Number(m[3] ?? 0);
  const meridiem = m[4]?.toLowerCase().replace(/\./g, "");
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === "am") hours = hours === 12 ? 0 : hours;
    else hours = hours === 12 ? 12 : hours + 12;
  }
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

/** "02:30:20" (hours may exceed 24) → seconds. */
function parseClockDuration(value: string): number | null {
  const m = /^(\d{1,4}):([0-5]\d)(?::([0-5]\d))?$/.exec(value.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0) : null;
}

/** "2.51" or "2,51" decimal hours → seconds. */
function parseDecimalDuration(value: string): number | null {
  const m = /^(\d{1,4})(?:[.,](\d{1,6}))?$/.exec(value.trim());
  if (!m) return null;
  const fraction = Number(`0.${m[2] ?? "0"}`);
  return Number(m[1]) * 3600 + Math.round(fraction * 3600);
}

function localInstant(date: PlainDate, secondsOfDay: number): Date {
  const hh = String(Math.floor(secondsOfDay / 3600)).padStart(2, "0");
  const mm = String(Math.floor((secondsOfDay % 3600) / 60)).padStart(2, "0");
  return new Date(fromLocal(date, `${hh}:${mm}`).getTime() + (secondsOfDay % 60) * 1000);
}

function parseBillable(value: string | undefined): boolean | null {
  const v = (value ?? "").trim().toLowerCase();
  if (["yes", "ja", "true", "1", "y"].includes(v)) return true;
  if (["no", "nein", "false", "0", "n"].includes(v)) return false;
  return null;
}

export function parseClockifyCsv(text: string, { dateOrder }: { dateOrder?: DateOrder } = {}): ParsedClockify {
  if (typeof text !== "string" || text.length > MAX_FILE_CHARS) {
    throw new ServiceError("VALIDATION", "File too large", { field: "file", details: { reason: "tooLarge" } });
  }
  const table = parseCsv(text);
  const header = table[0];
  if (!header) throw new ServiceError("VALIDATION", "Empty file", { field: "file", details: { reason: "empty" } });

  const index = new Map<Column, number>();
  const normalized = header.map(normalizeHeader);
  for (const [column, names] of Object.entries(HEADERS) as [Column, string[]][]) {
    const i = normalized.findIndex((h) => names.includes(h));
    if (i >= 0) index.set(column, i);
  }
  if (!index.has("startDate") || (!index.has("duration") && !index.has("durationDecimal") && !index.has("endTime"))) {
    throw new ServiceError("VALIDATION", "Not a Clockify detailed report", { field: "file", details: { reason: "format" } });
  }

  const body = table.slice(1);
  if (body.length > MAX_ROWS) {
    throw new ServiceError("VALIDATION", "Too many rows", { field: "file", details: { reason: "tooLarge" } });
  }
  const cell = (row: string[], column: Column) => {
    const i = index.get(column);
    return i === undefined ? "" : (row[i] ?? "").trim();
  };

  const detected = detectDateOrder(body.map((r) => cell(r, "startDate")));
  const order = dateOrder ?? detected.order;
  const rows: ClockifyRow[] = [];
  const errors: RowError[] = [];

  body.forEach((row, i) => {
    const line = i + 2;
    const date = parseDateWith(cell(row, "startDate"), order);
    if (!date) return errors.push({ line, reason: "date" });

    const startText = cell(row, "startTime");
    const startSeconds = startText ? parseClockTime(startText) : null;
    if (startText && startSeconds === null) return errors.push({ line, reason: "time" });
    const start = startSeconds === null ? null : localInstant(date, startSeconds);

    let seconds = cell(row, "duration") ? parseClockDuration(cell(row, "duration")) : null;
    if (seconds === null && cell(row, "durationDecimal")) seconds = parseDecimalDuration(cell(row, "durationDecimal"));
    if (seconds === null && start && cell(row, "endTime")) {
      const endSeconds = parseClockTime(cell(row, "endTime"));
      const endDate = cell(row, "endDate") ? parseDateWith(cell(row, "endDate"), order) : date;
      if (endSeconds !== null && endDate) seconds = (localInstant(endDate, endSeconds).getTime() - start.getTime()) / 1000;
    }
    if (seconds === null || seconds < 0) return errors.push({ line, reason: "duration" });

    const description = cell(row, "description");
    const task = cell(row, "task");
    rows.push({
      line,
      client: cell(row, "client"),
      project: cell(row, "project"),
      description: description && task ? `${description} (${task})` : description || task,
      billable: parseBillable(cell(row, "billable")),
      date,
      startedAt: start ? new Date(Math.floor(start.getTime() / MINUTE) * MINUTE) : null,
      durationMinutes: Math.round(seconds / 60),
    });
  });

  return { rows, errors, dateOrder: order, dateOrderAmbiguous: dateOrder ? false : detected.ambiguous };
}

// --- Mapping and preview -----------------------------------------------------------------

export const importTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("project"), projectId: z.uuid() }),
  z.object({ kind: z.literal("create") }),
  z.object({ kind: z.literal("none") }),
]);
export type ImportTarget = z.infer<typeof importTarget>;

export type ImportGroup = {
  key: string;
  client: string;
  project: string;
  entries: number;
  minutes: number;
  suggestion: ImportTarget;
};

export type ImportPreview = {
  dateOrder: DateOrder;
  dateOrderAmbiguous: boolean;
  entries: number;
  minutes: number;
  from: PlainDate | null;
  to: PlainDate | null;
  duplicates: number;
  errors: RowError[];
  groups: ImportGroup[];
};

/** One mapping per Clockify client and project pair. */
export const groupKey = (row: Pick<ClockifyRow, "client" | "project">) => JSON.stringify([row.client, row.project]);

const fold = (s: string) => s.trim().toLocaleLowerCase("de");

type ExistingProject = { id: string; name: string; clientName: string };

async function existingProjects(db: Db): Promise<ExistingProject[]> {
  return db
    .select({ id: projects.id, name: projects.name, clientName: clients.name })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id));
}

/** Same client and project name; else a project name that exists only once; else create or leave empty. */
function suggest(group: { client: string; project: string }, known: ExistingProject[]): ImportTarget {
  if (!group.project) return { kind: "none" };
  const byName = known.filter((p) => fold(p.name) === fold(group.project));
  const sameClient = byName.find((p) => fold(p.clientName) === fold(group.client));
  if (sameClient) return { kind: "project", projectId: sameClient.id };
  if (byName.length === 1) return { kind: "project", projectId: byName[0]!.id };
  return group.client ? { kind: "create" } : { kind: "none" };
}

const fingerprint = (startedAt: Date | null, date: PlainDate, minutes: number, description: string) =>
  `${startedAt ? startedAt.toISOString() : date}|${minutes}|${description}`;

async function existingFingerprints(db: Db, from: PlainDate, to: PlainDate): Promise<Set<string>> {
  const rows = await db
    .select({
      startedAt: timeEntries.startedAt,
      localDate: timeEntries.localDate,
      durationMinutes: timeEntries.durationMinutes,
      description: timeEntries.description,
    })
    .from(timeEntries)
    .where(and(gte(timeEntries.localDate, from), lte(timeEntries.localDate, to)));
  return new Set(rows.map((r) => fingerprint(r.startedAt, r.localDate, r.durationMinutes ?? 0, r.description)));
}

function dateRange(rows: ClockifyRow[]): { from: PlainDate; to: PlainDate } | null {
  if (rows.length === 0) return null;
  const dates = rows.map((r) => r.date).sort();
  return { from: dates[0]!, to: dates.at(-1)! };
}

/** Splits rows into new ones and duplicates (already in the database or earlier in the file). */
function splitDuplicates(rows: ClockifyRow[], known: Set<string>) {
  const seen = new Set(known);
  const fresh: ClockifyRow[] = [];
  let duplicates = 0;
  for (const row of rows) {
    const key = fingerprint(row.startedAt, row.date, row.durationMinutes, row.description);
    if (seen.has(key)) duplicates++;
    else {
      seen.add(key);
      fresh.push(row);
    }
  }
  return { fresh, duplicates };
}

export async function previewClockifyImport(db: Db, text: string, options: { dateOrder?: DateOrder } = {}): Promise<ImportPreview> {
  const parsed = parseClockifyCsv(text, { dateOrder: z.enum(DATE_ORDERS).optional().parse(options.dateOrder) });
  const range = dateRange(parsed.rows);
  const known = range ? await existingFingerprints(db, range.from, range.to) : new Set<string>();
  const { duplicates } = splitDuplicates(parsed.rows, known);
  const projectsKnown = await existingProjects(db);

  const groups = new Map<string, ImportGroup>();
  for (const row of parsed.rows) {
    const key = groupKey(row);
    let group = groups.get(key);
    if (!group) {
      group = { key, client: row.client, project: row.project, entries: 0, minutes: 0, suggestion: { kind: "none" } };
      group.suggestion = suggest(group, projectsKnown);
      groups.set(key, group);
    }
    group.entries++;
    group.minutes += row.durationMinutes;
  }

  return {
    dateOrder: parsed.dateOrder,
    dateOrderAmbiguous: parsed.dateOrderAmbiguous,
    entries: parsed.rows.length,
    minutes: parsed.rows.reduce((sum, r) => sum + r.durationMinutes, 0),
    from: range?.from ?? null,
    to: range?.to ?? null,
    duplicates,
    errors: parsed.errors,
    groups: [...groups.values()].sort((a, b) => fold(a.client).localeCompare(fold(b.client)) || fold(a.project).localeCompare(fold(b.project))),
  };
}

export const importOptions = z.object({
  dateOrder: z.enum(DATE_ORDERS).optional(),
  targets: z.record(z.string(), importTarget),
});
export type ImportOptions = z.input<typeof importOptions>;

export type ImportResult = {
  imported: number;
  duplicates: number;
  invalid: number;
  createdClients: number;
  createdProjects: number;
};

/**
 * Imports the file with the confirmed mapping, all or nothing. Clients and
 * projects marked "create" are created first, with a colour of their own.
 */
export async function importClockify(ctx: ServiceContext, text: string, input: ImportOptions): Promise<ImportResult> {
  const options = importOptions.parse(input);
  const parsed = parseClockifyCsv(text, { dateOrder: options.dateOrder });
  const range = dateRange(parsed.rows);
  const now = ctx.now();

  return ctx.db.transaction(async (tx) => {
    const known = range ? await existingFingerprints(tx as unknown as Db, range.from, range.to) : new Set<string>();
    const { fresh, duplicates } = splitDuplicates(parsed.rows, known);

    const clientIds = new Map<string, string>();
    const projectIds = new Map<string, string | null>();
    const billableDefaults = new Map<string, boolean>();
    let createdClients = 0;
    let createdProjects = 0;
    let colorIndex = (await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(clients))[0]?.n ?? 0;

    const allProjects = await tx
      .select({ id: projects.id, billableDefault: projects.billableDefault })
      .from(projects);
    for (const p of allProjects) billableDefaults.set(p.id, p.billableDefault);

    async function clientFor(name: string): Promise<string> {
      const folded = fold(name);
      const cached = clientIds.get(folded);
      if (cached) return cached;
      const [found] = await tx.select({ id: clients.id }).from(clients).where(sql`lower(${clients.name}) = lower(${name})`);
      if (found) {
        clientIds.set(folded, found.id);
        return found.id;
      }
      const [created] = await tx
        .insert(clients)
        .values({ name, color: COLOR_PRESETS[colorIndex++ % COLOR_PRESETS.length]!, createdAt: now, updatedAt: now })
        .returning();
      await writeAudit(tx, ctx.actor, { action: "create", entity: "client", entityId: created!.id, payload: { name, source: "clockify" } });
      createdClients++;
      clientIds.set(folded, created!.id);
      return created!.id;
    }

    for (const row of fresh) {
      const key = groupKey(row);
      if (projectIds.has(key)) continue;
      const target = options.targets[key] ?? { kind: "none" };
      if (target.kind === "none") projectIds.set(key, null);
      else if (target.kind === "project") {
        if (!billableDefaults.has(target.projectId)) throw new ServiceError("NOT_FOUND", "Project not found", { field: key });
        projectIds.set(key, target.projectId);
      } else {
        if (!row.client || !row.project) throw new ServiceError("VALIDATION", "Nothing to create", { field: key });
        const clientId = await clientFor(row.client);
        const [existing] = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.clientId, clientId), sql`lower(${projects.name}) = lower(${row.project})`));
        if (existing) projectIds.set(key, existing.id);
        else {
          const [created] = await tx
            .insert(projects)
            .values({ clientId, name: row.project, createdAt: now, updatedAt: now })
            .returning();
          await writeAudit(tx, ctx.actor, {
            action: "create",
            entity: "project",
            entityId: created!.id,
            payload: { clientId, name: row.project, source: "clockify" },
          });
          billableDefaults.set(created!.id, created!.billableDefault);
          createdProjects++;
          projectIds.set(key, created!.id);
        }
      }
    }

    const values = fresh.map((row) => {
      const projectId = projectIds.get(groupKey(row)) ?? null;
      return {
        projectId,
        description: row.description,
        startedAt: row.startedAt,
        endedAt: row.startedAt ? new Date(row.startedAt.getTime() + row.durationMinutes * MINUTE) : null,
        durationMinutes: row.durationMinutes,
        localDate: row.date,
        billable: row.billable ?? (projectId ? (billableDefaults.get(projectId) ?? true) : true),
        createdAt: now,
        updatedAt: now,
      };
    });
    await assertKitsOpen(tx, values);
    const ids: string[] = [];
    for (let i = 0; i < values.length; i += 500) {
      const inserted = await tx.insert(timeEntries).values(values.slice(i, i + 500)).returning({ id: timeEntries.id });
      ids.push(...inserted.map((r) => r.id));
    }

    await markKitsStale(tx, ctx, values);
    await writeAudit(tx, ctx.actor, {
      action: "import",
      entity: "time_entry",
      payload: {
        source: "clockify",
        imported: ids.length,
        duplicates,
        invalid: parsed.errors.length,
        from: range?.from ?? null,
        to: range?.to ?? null,
        ids,
      },
    });
    return { imported: ids.length, duplicates, invalid: parsed.errors.length, createdClients, createdProjects };
  });
}
