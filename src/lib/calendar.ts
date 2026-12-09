import { addDays, isPlainDate, periodRange, startOfWeek, type Period, type PlainDate, type WeekStart } from "./time-zone";

/**
 * Helpers for the date fields and their calendar. Dates stay "YYYY-MM-DD"
 * strings, so nothing depends on the browser's time zone or language.
 */

const pad = (n: number, length = 2) => String(n).padStart(length, "0");

/** The six weeks a month calendar shows, starting on the given weekday. */
export function monthGrid(month: Period, weekStartsOn: WeekStart = 1): PlainDate[] {
  const start = startOfWeek(periodRange(month).from, weekStartsOn);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** The same day `months` later, or that month's last day if it is shorter (31 Jan + 1 → 28 Feb). */
export function addMonths(date: PlainDate, months: number): PlainDate {
  if (!isPlainDate(date)) throw new RangeError(`Invalid date: ${date}`);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const index = y * 12 + m - 1 + months;
  const period = `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`;
  const lastDay = Number(periodRange(period).to.slice(8));
  return `${period}-${pad(Math.min(d, lastDay))}`;
}

function build(year: number, month: number, day: number): PlainDate | null {
  const date = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  return isPlainDate(date) ? date : null;
}

/**
 * Reads a typed date, day first as in German: "9.12.2026", "9.12.26",
 * "9.12." or "9.12" (in the reference year), "9" (in the reference month),
 * digits only ("0912", "091226", "09122026") and ISO "2026-12-09". Commas,
 * slashes and spaces separate like dots. Anything else, 31.2. included, is null.
 */
export function parseDateInput(text: string, reference: PlainDate): PlainDate | null {
  const value = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (iso) return build(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const [refYear, refMonth] = reference.split("-").map(Number) as [number, number];
  const year = (digits: string | undefined) => (digits === undefined ? refYear : digits.length === 2 ? 2000 + Number(digits) : Number(digits));

  const compact = /^(\d{2})(\d{2})(\d{2}|\d{4})?$/.exec(value);
  if (compact) return build(year(compact[3]), Number(compact[2]), Number(compact[1]));

  const parts = /^(\d{1,2})(?:\.(\d{1,2})(?:\.(\d{2}|\d{4})?)?)?\.?$/.exec(value.replace(/\s*[.,/\s]\s*/g, "."));
  if (!parts) return null;
  return build(year(parts[3]), parts[2] === undefined ? refMonth : Number(parts[2]), Number(parts[1]));
}

/** A date as a date field shows it: "09.12.2026" in German, "2026-12-09" in English. */
export function formatDateInput(date: PlainDate, locale: string): string {
  return locale === "de" ? `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}` : date;
}

/** The placeholder that matches formatDateInput. */
export function dateInputPattern(locale: string): string {
  return locale === "de" ? "TT.MM.JJJJ" : "YYYY-MM-DD";
}
