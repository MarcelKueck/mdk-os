/**
 * Calendar and time-zone helpers. Times are stored in UTC and shown in
 * Europe/Berlin. Plain dates travel as "YYYY-MM-DD" strings and plain times as
 * "HH:mm", so nothing depends on the time zone of the server or the browser.
 */

export const APP_TIME_ZONE = "Europe/Berlin";

/** A calendar date, "YYYY-MM-DD". */
export type PlainDate = string;
/** A wall-clock time, "HH:mm". */
export type PlainTime = string;
/** A month, "YYYY-MM". */
export type Period = string;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function isPlainDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

export function isPlainTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function isPeriod(value: string): boolean {
  return PERIOD_RE.test(value);
}

function parseDate(date: PlainDate): [number, number, number] {
  if (!isPlainDate(date)) throw new RangeError(`Invalid date: ${date}`);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return [y, m, d];
}

function parseTime(time: PlainTime): [number, number] {
  const m = TIME_RE.exec(time);
  if (!m) throw new RangeError(`Invalid time: ${time}`);
  return [Number(m[1]), Number(m[2])];
}

const pad = (n: number, len = 2) => String(n).padStart(len, "0");

function formatUtcDate(ms: number): PlainDate {
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// --- Zoned parts -----------------------------------------------------------

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts: Partial<ZonedParts> = {};
  for (const part of formatterFor(timeZone).formatToParts(instant)) {
    if (
      part.type === "year" ||
      part.type === "month" ||
      part.type === "day" ||
      part.type === "hour" ||
      part.type === "minute" ||
      part.type === "second"
    ) {
      parts[part.type] = Number(part.value);
    }
  }
  return parts as ZonedParts;
}

/** Offset of the zone from UTC at the given instant, in minutes (Berlin: 60 or 120). */
export function zoneOffsetMinutes(instant: Date, timeZone = APP_TIME_ZONE): number {
  const p = zonedParts(instant, timeZone);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const wholeSeconds = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((wallAsUtc - wholeSeconds) / MINUTE);
}

/** Calendar date of an instant in the app's time zone. */
export function toLocalDate(instant: Date, timeZone = APP_TIME_ZONE): PlainDate {
  const p = zonedParts(instant, timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** Wall-clock time ("HH:mm") of an instant in the app's time zone. */
export function toLocalTime(instant: Date, timeZone = APP_TIME_ZONE): PlainTime {
  const p = zonedParts(instant, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * The UTC instant of a wall-clock time in the app's time zone.
 *
 * Around daylight-saving changes it behaves like Temporal's "compatible"
 * disambiguation: a time that is skipped in spring (02:30 on the last Sunday
 * of March) moves forward by the gap and becomes 03:30; a time that occurs
 * twice in autumn (02:30 on the last Sunday of October) resolves to the first
 * occurrence, still in summer time.
 */
export function fromLocal(date: PlainDate, time: PlainTime, timeZone = APP_TIME_ZONE): Date {
  const [y, mo, d] = parseDate(date);
  const [h, mi] = parseTime(time);
  const wall = Date.UTC(y, mo - 1, d, h, mi);

  // Offsets a day before and after are clear of any transition.
  const before = zoneOffsetMinutes(new Date(wall - DAY), timeZone);
  const after = zoneOffsetMinutes(new Date(wall + DAY), timeZone);
  if (before === after) return new Date(wall - before * MINUTE);

  const candidateBefore = wall - before * MINUTE;
  const candidateAfter = wall - after * MINUTE;
  const beforeValid = zoneOffsetMinutes(new Date(candidateBefore), timeZone) === before;
  const afterValid = zoneOffsetMinutes(new Date(candidateAfter), timeZone) === after;

  if (beforeValid && afterValid) return new Date(Math.min(candidateBefore, candidateAfter));
  if (beforeValid) return new Date(candidateBefore);
  if (afterValid) return new Date(candidateAfter);
  // Skipped wall time: shift forward by the gap.
  return new Date(candidateBefore);
}

// --- Plain date arithmetic ---------------------------------------------------

export function addDays(date: PlainDate, days: number): PlainDate {
  const [y, m, d] = parseDate(date);
  return formatUtcDate(Date.UTC(y, m - 1, d + days));
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(date: PlainDate): number {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export type WeekStart = 1 | 0;

/** First day of the week containing `date`. Weeks start on Monday by default. */
export function startOfWeek(date: PlainDate, weekStartsOn: WeekStart = 1): PlainDate {
  const diff = (weekday(date) - weekStartsOn + 7) % 7;
  return addDays(date, -diff);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: PlainDate, b: PlainDate): number {
  const [ya, ma, da] = parseDate(a);
  const [yb, mb, db] = parseDate(b);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / DAY);
}

/** The month a date belongs to, "YYYY-MM". */
export function periodOf(date: PlainDate): Period {
  parseDate(date);
  return date.slice(0, 7);
}

/** The month `months` after (or before, when negative) a month: "2026-12" + 1 → "2027-01". */
export function addPeriods(period: Period, months: number): Period {
  if (!isPeriod(period)) throw new RangeError(`Invalid period: ${period}`);
  const [y, m] = period.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + months;
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`;
}

/** First and last calendar day of a month (both inclusive). */
export function periodRange(period: Period): { from: PlainDate; to: PlainDate } {
  if (!isPeriod(period)) throw new RangeError(`Invalid period: ${period}`);
  const [y, m] = period.split("-").map(Number) as [number, number];
  return {
    from: formatUtcDate(Date.UTC(y, m - 1, 1)),
    to: formatUtcDate(Date.UTC(y, m, 0)),
  };
}

/** Today's date in the app's time zone. */
export function today(now: Date = new Date()): PlainDate {
  return toLocalDate(now);
}
