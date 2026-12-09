import { and, desc, eq, gte, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db, DbOrTx } from "@/db/client";
import { auditLog } from "@/lib/audit/schema";
import { diff, writeAudit } from "@/lib/audit";
import { csvField, toCsv } from "@/lib/csv";
import { isForeignKeyViolation, isUniqueViolation, ServiceError, type ServiceContext } from "@/lib/service";
import {
  addDays,
  daysBetween,
  fromLocal,
  startOfWeek,
  toLocalDate,
  toLocalTime,
  type PlainDate,
  type PlainTime,
  type WeekStart,
} from "@/lib/time-zone";
import { optional, optionalUuid, plainDate, type FieldError } from "@/lib/validation";
import { clients, projects } from "@/modules/crm/schema";
import { effectiveColor, projectOptions, type ProjectOptionGroup } from "@/modules/crm/service";
import { assertKitsOpen, markKitsStale } from "@/modules/month/stale";
import { formatDecimalHours, formatDuration, MAX_ENTRY_MINUTES, parseDuration, parseTimeOfDay } from "./duration";
import { timeEntries, type TimeEntry } from "./schema";

export { formatDuration, parseDuration, parseTimeOfDay } from "./duration";

/**
 * Time tracking rules. Times are stored in UTC and shown in Europe/Berlin; an
 * entry belongs to the calendar day (and month) of its local start. Durations
 * are whole minutes: a stopped timer has start and end on whole minutes, so
 * start, end and duration always agree.
 *
 * An entry has one of three shapes, enforced by the database:
 * running (start only), timed (start, end, duration) or duration only.
 */

const MINUTE = 60_000;

// --- Field schemas ---------------------------------------------------------------

/** "9", "930", "9:30" → "09:30". */
const timeOfDay = z.string().transform((value, ctx) => {
  const parsed = parseTimeOfDay(value);
  if (!parsed) {
    ctx.addIssue({ code: "custom", message: "time" satisfies FieldError });
    return z.NEVER;
  }
  return parsed;
});

/** "1:30", "1,5", "90m" → minutes, from one minute to 24 hours. */
const typedDuration = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const minutes = typeof value === "number" ? value : parseDuration(value);
  if (minutes === null || !Number.isInteger(minutes) || minutes < 1 || minutes > MAX_ENTRY_MINUTES) {
    ctx.addIssue({ code: "custom", message: "duration" satisfies FieldError });
    return z.NEVER;
  }
  return minutes;
});

const description = z.string().trim().max(2000);

export const startInput = z.object({
  projectId: optionalUuid.optional(),
  description: description.optional(),
  billable: z.boolean().optional(),
});
export type StartInput = z.input<typeof startInput>;

export const manualEntryInput = z.object({
  date: plainDate,
  projectId: optionalUuid.optional(),
  description: description.default(""),
  billable: z.boolean().optional(),
  start: optional(timeOfDay),
  end: optional(timeOfDay),
  duration: optional(typedDuration),
});
export type ManualEntryInput = z.input<typeof manualEntryInput>;

export const entryPatch = z
  .object({
    description: description.optional(),
    projectId: optionalUuid.optional(),
    billable: z.boolean().optional(),
    date: plainDate.optional(),
    start: timeOfDay.optional(),
    end: timeOfDay.optional(),
    duration: typedDuration.optional(),
  })
  .strict();
export type EntryPatch = z.input<typeof entryPatch>;

// --- Reading -----------------------------------------------------------------------

export type EntryProject = {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  billableDefault: boolean;
  clientId: string;
  clientName: string;
  clientColor: string;
};
export type EntryRow = TimeEntry & { project: EntryProject | null };

const isRunning = and(isNotNull(timeEntries.startedAt), isNull(timeEntries.endedAt));
const isFinished = or(isNull(timeEntries.startedAt), isNotNull(timeEntries.endedAt));

function selectEntries(db: DbOrTx) {
  return db
    .select({
      entry: timeEntries,
      project: {
        id: projects.id,
        name: projects.name,
        color: projects.color,
        archived: projects.archived,
        billableDefault: projects.billableDefault,
      },
      client: { id: clients.id, name: clients.name, color: clients.color, archived: clients.archived },
    })
    .from(timeEntries)
    .leftJoin(projects, eq(timeEntries.projectId, projects.id))
    .leftJoin(clients, eq(projects.clientId, clients.id));
}

type SelectedRow = Awaited<ReturnType<ReturnType<typeof selectEntries>["execute"]>>[number];

function toEntryRow({ entry, project, client }: SelectedRow): EntryRow {
  return {
    ...entry,
    project:
      project && client
        ? {
            id: project.id,
            name: project.name,
            color: effectiveColor(project, client),
            archived: project.archived || client.archived,
            billableDefault: project.billableDefault,
            clientId: client.id,
            clientName: client.name,
            clientColor: client.color,
          }
        : null,
  };
}

/** The running timer, if any. There is at most one. */
export async function getRunningTimer(db: DbOrTx): Promise<EntryRow | null> {
  const [row] = await selectEntries(db).where(isRunning).limit(1);
  return row ? toEntryRow(row) : null;
}

export async function getEntry(db: DbOrTx, id: string): Promise<EntryRow | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const [row] = await selectEntries(db).where(eq(timeEntries.id, id));
  return row ? toEntryRow(row) : null;
}

export const entryFilter = z.object({
  from: optional(plainDate),
  to: optional(plainDate),
  clientId: optional(z.uuid()),
  projectId: optional(z.uuid()),
  billable: optional(z.enum(["yes", "no"])),
});
export type EntryFilter = z.output<typeof entryFilter>;

/** Finished entries matching the filter, newest first. The running timer is shown in the timer bar instead. */
export async function listEntries(db: Db, filter: EntryFilter = {}): Promise<EntryRow[]> {
  const conditions: (SQL | undefined)[] = [isFinished];
  if (filter.from) conditions.push(gte(timeEntries.localDate, filter.from));
  if (filter.to) conditions.push(lte(timeEntries.localDate, filter.to));
  if (filter.projectId) conditions.push(eq(timeEntries.projectId, filter.projectId));
  if (filter.clientId) conditions.push(eq(projects.clientId, filter.clientId));
  if (filter.billable) conditions.push(eq(timeEntries.billable, filter.billable === "yes"));
  const rows = await selectEntries(db)
    .where(and(...conditions))
    .orderBy(desc(timeEntries.localDate), sql`${timeEntries.startedAt} desc nulls last`, desc(timeEntries.createdAt));
  return rows.map(toEntryRow);
}

/** The project of the most recently created entry, unless archived: the picker's default. */
export async function lastUsedProjectId(db: Db): Promise<string | null> {
  const [row] = await db
    .select({ projectId: timeEntries.projectId })
    .from(timeEntries)
    .innerJoin(projects, eq(timeEntries.projectId, projects.id))
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(and(eq(projects.archived, false), eq(clients.archived, false)))
    .orderBy(desc(timeEntries.createdAt))
    .limit(1);
  return row?.projectId ?? null;
}

export type TimerState = {
  running: EntryRow | null;
  options: ProjectOptionGroup[];
  lastProjectId: string | null;
};

/** Everything the timer bar needs. */
export async function getTimerState(db: Db): Promise<TimerState> {
  const [running, lastProjectId] = await Promise.all([getRunningTimer(db), lastUsedProjectId(db)]);
  const options = await projectOptions(db, { include: [running?.projectId ?? null] });
  return { running, options, lastProjectId };
}

// --- Timer -------------------------------------------------------------------------

function floorToMinute(instant: Date): Date {
  return new Date(Math.floor(instant.getTime() / MINUTE) * MINUTE);
}

function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * MINUTE);
}

/** A project an entry may be assigned to: it exists and is not archived. */
async function assignableProject(tx: DbOrTx, projectId: string) {
  const [row] = await tx
    .select({ id: projects.id, billableDefault: projects.billableDefault, archived: projects.archived, clientArchived: clients.archived })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.id, projectId));
  if (!row) throw new ServiceError("NOT_FOUND", "Project not found", { field: "projectId" });
  if (row.archived || row.clientArchived) {
    throw new ServiceError("VALIDATION", "Project is archived", { field: "projectId" });
  }
  return row;
}

/** Stops a running entry at `now`: start and end on whole minutes. */
async function finishRunning(tx: DbOrTx, ctx: ServiceContext, running: TimeEntry, now: Date): Promise<TimeEntry> {
  const startedAt = floorToMinute(running.startedAt!);
  const endedAt = new Date(Math.max(floorToMinute(now).getTime(), startedAt.getTime()));
  const durationMinutes = Math.round((endedAt.getTime() - startedAt.getTime()) / MINUTE);
  const [stopped] = await tx
    .update(timeEntries)
    .set({ startedAt, endedAt, durationMinutes, updatedAt: now })
    .where(eq(timeEntries.id, running.id))
    .returning();
  await writeAudit(tx, ctx.actor, {
    action: "stop",
    entity: "time_entry",
    entityId: running.id,
    payload: { startedAt, endedAt, durationMinutes },
  });
  await markKitsStale(tx, ctx, [stopped!]);
  return stopped!;
}

async function lockRunning(tx: DbOrTx): Promise<TimeEntry | undefined> {
  const [running] = await tx.select().from(timeEntries).where(isRunning).for("update");
  return running;
}

/**
 * Starts a timer. A timer that is already running is stopped first, so
 * switching tasks is one click. If two devices start at the same moment,
 * the database lets only one through and the other gets TIMER_RUNNING.
 */
export async function startTimer(ctx: ServiceContext, input: StartInput = {}): Promise<TimeEntry> {
  const data = startInput.parse(input);
  const now = ctx.now();
  try {
    return await ctx.db.transaction(async (tx) => {
      const project = data.projectId ? await assignableProject(tx, data.projectId) : null;
      const running = await lockRunning(tx);
      if (running) await finishRunning(tx, ctx, running, now);
      const [entry] = await tx
        .insert(timeEntries)
        .values({
          projectId: project?.id ?? null,
          description: data.description ?? "",
          billable: data.billable ?? project?.billableDefault ?? true,
          startedAt: now,
          localDate: toLocalDate(now),
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      await writeAudit(tx, ctx.actor, {
        action: "start",
        entity: "time_entry",
        entityId: entry!.id,
        payload: { projectId: entry!.projectId, description: entry!.description, startedAt: now },
      });
      return entry!;
    });
  } catch (error) {
    if (isUniqueViolation(error, "time_entries_single_running")) throw new ServiceError("TIMER_RUNNING");
    throw error;
  }
}

export async function stopTimer(ctx: ServiceContext): Promise<TimeEntry> {
  return ctx.db.transaction(async (tx) => {
    const running = await lockRunning(tx);
    if (!running) throw new ServiceError("NO_TIMER_RUNNING");
    return finishRunning(tx, ctx, running, ctx.now());
  });
}

/** "Continue": a new timer with the entry's project, description and billable flag. */
export async function continueEntry(ctx: ServiceContext, id: string): Promise<TimeEntry> {
  const entry = await getEntry(ctx.db, id);
  if (!entry) throw new ServiceError("NOT_FOUND");
  return startTimer(ctx, {
    projectId: entry.project && !entry.project.archived ? entry.project.id : null,
    description: entry.description,
    billable: entry.billable,
  });
}

// --- Manual entries and edits --------------------------------------------------------

function invalid(field: string, reason: FieldError): ServiceError {
  return new ServiceError("VALIDATION", `${field}: ${reason}`, { field, details: { reason } });
}

/** End time on the start's date; an end before the start means the next day. */
function endInstant(date: PlainDate, start: PlainTime, end: PlainTime): Date {
  return fromLocal(end < start ? addDays(date, 1) : date, end);
}

type Timing = Pick<TimeEntry, "startedAt" | "endedAt" | "durationMinutes" | "localDate">;

function timed(startedAt: Date, endedAt: Date, localDate: PlainDate, field = "end"): Timing {
  const durationMinutes = Math.round((endedAt.getTime() - startedAt.getTime()) / MINUTE);
  if (durationMinutes < 0 || durationMinutes > MAX_ENTRY_MINUTES) throw invalid(field, "range");
  return { startedAt, endedAt, durationMinutes, localDate };
}

/**
 * A manual entry: date plus either start and end, start and duration, or a
 * duration alone ("1:30", "1,5", "90m").
 */
export async function createEntry(ctx: ServiceContext, input: ManualEntryInput): Promise<TimeEntry> {
  const data = manualEntryInput.parse(input);
  let timing: Timing;
  if (data.start !== undefined && data.end !== undefined) {
    timing = timed(fromLocal(data.date, data.start), endInstant(data.date, data.start, data.end), data.date);
  } else if (data.start !== undefined && data.duration !== undefined) {
    const startedAt = fromLocal(data.date, data.start);
    timing = timed(startedAt, addMinutes(startedAt, data.duration), data.date, "duration");
  } else if (data.duration !== undefined) {
    timing = { startedAt: null, endedAt: null, durationMinutes: data.duration, localDate: data.date };
  } else if (data.start !== undefined) {
    throw invalid("end", "required");
  } else if (data.end !== undefined) {
    throw invalid("start", "required");
  } else {
    throw invalid("duration", "required");
  }

  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const project = data.projectId ? await assignableProject(tx, data.projectId) : null;
    await assertKitsOpen(tx, [{ projectId: project?.id ?? null, localDate: timing.localDate }]);
    const [entry] = await tx
      .insert(timeEntries)
      .values({
        ...timing,
        projectId: project?.id ?? null,
        description: data.description,
        billable: data.billable ?? project?.billableDefault ?? true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await writeAudit(tx, ctx.actor, { action: "create", entity: "time_entry", entityId: entry!.id, payload: entry });
    await markKitsStale(tx, ctx, [entry!]);
    return entry!;
  });
}

type Patch = z.output<typeof entryPatch>;

/** New start, end, duration and date for an edit, following Clockify's behaviour. */
function patchedTiming(entry: TimeEntry, patch: Patch, now: Date): Partial<Timing> {
  if (patch.date === undefined && patch.start === undefined && patch.end === undefined && patch.duration === undefined) {
    return {};
  }
  const date = patch.date ?? entry.localDate;

  // Running: only the start can move, and not into the future.
  if (entry.startedAt && !entry.endedAt) {
    if (patch.end !== undefined || patch.duration !== undefined) {
      throw new ServiceError("TIMER_RUNNING", "Stop the timer first", { field: patch.end !== undefined ? "end" : "duration" });
    }
    const startedAt = fromLocal(date, patch.start ?? toLocalTime(entry.startedAt));
    if (startedAt > now) throw invalid("start", "future");
    return { startedAt, localDate: date };
  }

  // Duration only: a start time turns it into a timed entry.
  if (!entry.startedAt) {
    const duration = patch.duration ?? entry.durationMinutes!;
    if (patch.start === undefined) {
      if (patch.end !== undefined) throw invalid("end", "needsStart");
      return { durationMinutes: duration, localDate: date };
    }
    const startedAt = fromLocal(date, patch.start);
    const endedAt = patch.end !== undefined ? endInstant(date, patch.start, patch.end) : addMinutes(startedAt, duration);
    return timed(startedAt, endedAt, date);
  }

  // Timed: a new duration moves the end; a new start keeps the end where it is
  // (unless the end would come before it, then the duration is kept); a new
  // date moves the whole entry and keeps its wall-clock times.
  const start = patch.start ?? toLocalTime(entry.startedAt);
  const startedAt = fromLocal(date, start);
  if (patch.duration !== undefined) return timed(startedAt, addMinutes(startedAt, patch.duration), date, "duration");
  if (patch.end !== undefined) return timed(startedAt, endInstant(date, start, patch.end), date);
  const endDayOffset = daysBetween(entry.localDate, toLocalDate(entry.endedAt!));
  const keptEnd = fromLocal(addDays(date, endDayOffset), toLocalTime(entry.endedAt!));
  const keepsEnd = keptEnd >= startedAt && keptEnd.getTime() - startedAt.getTime() <= MAX_ENTRY_MINUTES * MINUTE;
  return timed(startedAt, keepsEnd ? keptEnd : addMinutes(startedAt, entry.durationMinutes!), date, "start");
}

async function lockEntry(tx: DbOrTx, id: string): Promise<TimeEntry> {
  if (!z.uuid().safeParse(id).success) throw new ServiceError("NOT_FOUND");
  const [entry] = await tx.select().from(timeEntries).where(eq(timeEntries.id, id)).for("update");
  if (!entry) throw new ServiceError("NOT_FOUND");
  return entry;
}

/** In-place edit of any field. Entries of an invoiced month are locked. */
export async function updateEntry(ctx: ServiceContext, id: string, input: EntryPatch): Promise<TimeEntry> {
  const patch = entryPatch.parse(input);
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const entry = await lockEntry(tx, id);
    if (entry.locked) throw new ServiceError("LOCKED");

    const next: Partial<TimeEntry> = { ...patchedTiming(entry, patch, now) };
    if (patch.description !== undefined) next.description = patch.description;
    if (patch.projectId !== undefined && patch.projectId !== entry.projectId) {
      const project = patch.projectId ? await assignableProject(tx, patch.projectId) : null;
      next.projectId = project?.id ?? null;
      // A new project brings its billable default, unless billable is set in the same edit.
      if (patch.billable === undefined) next.billable = project?.billableDefault ?? true;
    }
    if (patch.billable !== undefined) next.billable = patch.billable;

    const changes = diff(entry, next);
    if (!changes) return entry;
    // Moving an entry into a client's invoiced month is refused; edits within its month are not.
    if ((next.projectId !== undefined && next.projectId !== entry.projectId) || (next.localDate && next.localDate !== entry.localDate)) {
      await assertKitsOpen(tx, [{ projectId: next.projectId !== undefined ? next.projectId : entry.projectId, localDate: next.localDate ?? entry.localDate }]);
    }
    const [updated] = await tx
      .update(timeEntries)
      .set({ ...next, updatedAt: now })
      .where(eq(timeEntries.id, id))
      .returning();
    await writeAudit(tx, ctx.actor, { action: "update", entity: "time_entry", entityId: id, payload: changes });
    // A running timer is not part of any month yet; stopping it marks the kit.
    if (updated!.endedAt || !updated!.startedAt) await markKitsStale(tx, ctx, [entry, updated!]);
    return updated!;
  });
}

/** Deletes at once and keeps the full entry in the audit log, so "undo" can restore it. */
export async function deleteEntry(ctx: ServiceContext, id: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const entry = await lockEntry(tx, id);
    if (entry.locked) throw new ServiceError("LOCKED");
    await tx.delete(timeEntries).where(eq(timeEntries.id, id));
    await writeAudit(tx, ctx.actor, { action: "delete", entity: "time_entry", entityId: id, payload: entry });
    await markKitsStale(tx, ctx, [entry]);
  });
}

const deletedEntry = z.object({
  id: z.uuid(),
  projectId: z.uuid().nullable(),
  description: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  durationMinutes: z.number().int().nullable(),
  localDate: z.string(),
  billable: z.boolean(),
  createdAt: z.string(),
});

/** Undo for delete: restores the entry from its audit log snapshot, with its original id. */
export async function restoreEntry(ctx: ServiceContext, id: string): Promise<TimeEntry> {
  if (!z.uuid().safeParse(id).success) throw new ServiceError("NOT_FOUND");
  try {
    return await ctx.db.transaction(async (tx) => {
      const [existing] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(eq(timeEntries.id, id));
      if (existing) throw new ServiceError("CONFLICT", "Entry exists");
      const [log] = await tx
        .select({ payload: auditLog.payload })
        .from(auditLog)
        .where(and(eq(auditLog.entity, "time_entry"), eq(auditLog.entityId, id), eq(auditLog.action, "delete")))
        .orderBy(desc(auditLog.id))
        .limit(1);
      const snapshot = deletedEntry.safeParse(log?.payload);
      if (!snapshot.success) throw new ServiceError("NOT_FOUND");
      const s = snapshot.data;
      await assertKitsOpen(tx, [{ projectId: s.projectId, localDate: s.localDate }]);
      const [entry] = await tx
        .insert(timeEntries)
        .values({
          id: s.id,
          projectId: s.projectId,
          description: s.description,
          startedAt: s.startedAt ? new Date(s.startedAt) : null,
          endedAt: s.endedAt ? new Date(s.endedAt) : null,
          durationMinutes: s.durationMinutes,
          localDate: s.localDate,
          billable: s.billable,
          createdAt: new Date(s.createdAt),
          updatedAt: ctx.now(),
        })
        .returning();
      await writeAudit(tx, ctx.actor, { action: "restore", entity: "time_entry", entityId: id });
      await markKitsStale(tx, ctx, [entry!]);
      return entry!;
    });
  } catch (error) {
    if (isUniqueViolation(error, "time_entries_single_running")) throw new ServiceError("TIMER_RUNNING");
    if (isForeignKeyViolation(error)) throw new ServiceError("CONFLICT", "The project no longer exists");
    throw error;
  }
}

/** A copy of a finished entry with the same date, times, project and description. */
export async function duplicateEntry(ctx: ServiceContext, id: string): Promise<TimeEntry> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const entry = await lockEntry(tx, id);
    if (entry.startedAt && !entry.endedAt) throw new ServiceError("TIMER_RUNNING", "Cannot duplicate a running timer");
    await assertKitsOpen(tx, [entry]);
    const [copy] = await tx
      .insert(timeEntries)
      .values({
        projectId: entry.projectId,
        description: entry.description,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        durationMinutes: entry.durationMinutes,
        localDate: entry.localDate,
        billable: entry.billable,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await writeAudit(tx, ctx.actor, {
      action: "create",
      entity: "time_entry",
      entityId: copy!.id,
      payload: { duplicateOf: id },
    });
    await markKitsStale(tx, ctx, [copy!]);
    return copy!;
  });
}

// --- Grouping, totals, overlaps ----------------------------------------------------

export type DayGroup = { date: PlainDate; totalMinutes: number; entries: EntryRow[] };
export type WeekGroup = { start: PlainDate; end: PlainDate; totalMinutes: number; days: DayGroup[] };

/** Groups entries (sorted newest first) into weeks and days with totals. */
export function groupByWeek(rows: EntryRow[], weekStartsOn: WeekStart = 1): WeekGroup[] {
  const weeks: WeekGroup[] = [];
  for (const row of rows) {
    const weekStart = startOfWeek(row.localDate, weekStartsOn);
    let week = weeks.at(-1);
    if (!week || week.start !== weekStart) {
      week = { start: weekStart, end: addDays(weekStart, 6), totalMinutes: 0, days: [] };
      weeks.push(week);
    }
    let day = week.days.at(-1);
    if (!day || day.date !== row.localDate) {
      day = { date: row.localDate, totalMinutes: 0, entries: [] };
      week.days.push(day);
    }
    const minutes = row.durationMinutes ?? 0;
    day.entries.push(row);
    day.totalMinutes += minutes;
    week.totalMinutes += minutes;
  }
  return weeks;
}

/**
 * Ids of timed entries that overlap another one. Overlaps are flagged, not
 * blocked: a correction may be in progress.
 */
export function findOverlaps(rows: Pick<TimeEntry, "id" | "startedAt" | "endedAt">[]): Set<string> {
  const timedRows = rows
    .filter((r) => r.startedAt && r.endedAt && r.endedAt > r.startedAt)
    .toSorted((a, b) => a.startedAt!.getTime() - b.startedAt!.getTime());
  const overlapping = new Set<string>();
  let latest: (typeof timedRows)[number] | undefined;
  for (const row of timedRows) {
    if (latest && row.startedAt! < latest.endedAt!) {
      overlapping.add(row.id);
      overlapping.add(latest.id);
    }
    if (!latest || row.endedAt! > latest.endedAt!) latest = row;
  }
  return overlapping;
}

export type MinutesTotals = { total: number; billable: number };

/** Tracked minutes of finished entries, optionally per client, project and date range. */
export async function trackedMinutes(
  db: Db,
  { clientId, projectId, from, to }: { clientId?: string; projectId?: string; from?: PlainDate; to?: PlainDate } = {},
): Promise<MinutesTotals> {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${timeEntries.durationMinutes}), 0)`.mapWith(Number),
      billable: sql<number>`coalesce(sum(${timeEntries.durationMinutes}) filter (where ${timeEntries.billable}), 0)`.mapWith(Number),
    })
    .from(timeEntries)
    .leftJoin(projects, eq(timeEntries.projectId, projects.id))
    .where(
      and(
        isFinished,
        clientId ? eq(projects.clientId, clientId) : undefined,
        projectId ? eq(timeEntries.projectId, projectId) : undefined,
        from ? gte(timeEntries.localDate, from) : undefined,
        to ? lte(timeEntries.localDate, to) : undefined,
      ),
    );
  return { total: row?.total ?? 0, billable: row?.billable ?? 0 };
}

/** Tracked minutes per project (or per client), for lists. */
export async function trackedMinutesBy(
  db: Db,
  key: "project" | "client",
  { from, to }: { from?: PlainDate; to?: PlainDate } = {},
): Promise<Map<string, number>> {
  const column = key === "project" ? timeEntries.projectId : projects.clientId;
  const rows = await db
    .select({ id: column, minutes: sql<number>`coalesce(sum(${timeEntries.durationMinutes}), 0)`.mapWith(Number) })
    .from(timeEntries)
    .innerJoin(projects, eq(timeEntries.projectId, projects.id))
    .where(
      and(isFinished, from ? gte(timeEntries.localDate, from) : undefined, to ? lte(timeEntries.localDate, to) : undefined),
    )
    .groupBy(column);
  return new Map(rows.filter((r) => r.id !== null).map((r) => [r.id as string, r.minutes]));
}

/** Most recent finished entries of a project, for its page. */
export async function recentEntries(db: Db, projectId: string, limit = 10): Promise<EntryRow[]> {
  const rows = await selectEntries(db)
    .where(and(isFinished, eq(timeEntries.projectId, projectId)))
    .orderBy(desc(timeEntries.localDate), sql`${timeEntries.startedAt} desc nulls last`)
    .limit(limit);
  return rows.map(toEntryRow);
}

// --- CSV export ------------------------------------------------------------------------

const CSV_HEADERS = {
  de: ["Datum", "Start", "Ende", "Dauer (h:mm)", "Dauer (Stunden)", "Kunde", "Projekt", "Beschreibung", "Abrechenbar", "Abgerechnet"],
  en: ["Date", "Start", "End", "Duration (h:mm)", "Duration (hours)", "Client", "Project", "Description", "Billable", "Billed"],
} as const;

/**
 * The filtered list as CSV. German uses semicolons and decimal commas, the
 * way German spreadsheets open CSV files; English uses commas and points.
 * Starts with a byte order mark so spreadsheets read umlauts correctly.
 */
export function entriesToCsv(rows: EntryRow[], locale: "de" | "en"): string {
  const delimiter = locale === "de" ? ";" : ",";
  const yes = locale === "de" ? "ja" : "yes";
  const no = locale === "de" ? "nein" : "no";
  const date = (d: PlainDate) => (locale === "de" ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d);
  const lines = [CSV_HEADERS[locale].map((h) => csvField(h, delimiter))];
  for (const row of rows.toSorted((a, b) => a.localDate.localeCompare(b.localDate) || (a.startedAt?.getTime() ?? 0) - (b.startedAt?.getTime() ?? 0))) {
    const minutes = row.durationMinutes ?? 0;
    lines.push([
      csvField(date(row.localDate), delimiter),
      csvField(row.startedAt ? toLocalTime(row.startedAt) : "", delimiter),
      csvField(row.endedAt ? toLocalTime(row.endedAt) : "", delimiter),
      csvField(formatDuration(minutes), delimiter),
      csvField(formatDecimalHours(minutes, locale), delimiter),
      csvField(row.project?.clientName ?? "", delimiter, { text: true }),
      csvField(row.project?.name ?? "", delimiter, { text: true }),
      csvField(row.description, delimiter, { text: true }),
      csvField(row.billable ? yes : no, delimiter),
      csvField(row.billed ? yes : no, delimiter),
    ]);
  }
  return `﻿${toCsv(lines, delimiter)}`;
}


