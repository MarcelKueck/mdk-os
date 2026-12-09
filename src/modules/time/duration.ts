/**
 * Durations are whole minutes. These helpers parse what is typed into the
 * duration and time fields and format minutes for display. No database or
 * server imports: the browser uses them for instant feedback.
 */

/** Longest duration a single typed entry may have. Longer is almost always a typo. */
export const MAX_ENTRY_MINUTES = 24 * 60;

/**
 * Typed duration to minutes:
 * - "1:30" hours and minutes (seconds, as in "1:30:00", round to the nearest minute)
 * - "1.5" or "1,5" decimal hours; a bare "2" means two hours
 * - "90m" or "90 min" minutes
 * - "2h", "1h30", "1h 30m", "1,5h"
 * Returns null for anything else.
 */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;

  let m = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]) + (Number(m[3] ?? 0) >= 30 ? 1 : 0);

  m = /^(\d{1,5})(?:m|min)$/.exec(s);
  if (m) return Number(m[1]);

  m = /^(\d{1,3})(?:[.,](\d{1,2}))?h(?:(\d{1,2})(?:m|min)?)?$/.exec(s);
  if (m) {
    if (m[2] !== undefined && m[3] !== undefined) return null; // "1,5h30" is ambiguous
    const minutes = m[3] === undefined ? 0 : Number(m[3]);
    if (minutes > 59) return null;
    return Number(m[1]) * 60 + decimalHoursToMinutes(m[2]) + minutes;
  }

  m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(s);
  if (m) return Number(m[1]) * 60 + decimalHoursToMinutes(m[2]);

  return null;
}

/** ".5" → 30, ".25" → 15, ".1" → 6 minutes, rounded to whole minutes. */
function decimalHoursToMinutes(fraction: string | undefined): number {
  if (!fraction) return 0;
  const hundredths = Number(fraction.padEnd(2, "0"));
  return Math.round((hundredths * 60) / 100);
}

/**
 * Typed wall-clock time to "HH:mm": "9" → 09:00, "930" or "0930" → 09:30,
 * "9:30", "9.30", "21:15", "9:30 pm". Returns null for anything else.
 */
export function parseTimeOfDay(input: string): string | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  let hours: number;
  let minutes: number;

  const meridiem = /^(\d{1,2})(?:[:.]?(\d{2}))?(am|pm)$/.exec(s);
  const plain = /^(\d{1,2})(?:[:.,](\d{2}))?$/.exec(s);
  const compact = /^(\d{1,2})(\d{2})$/.exec(s);

  if (meridiem) {
    hours = Number(meridiem[1]);
    minutes = Number(meridiem[2] ?? 0);
    if (hours < 1 || hours > 12) return null;
    if (meridiem[3] === "am") hours = hours === 12 ? 0 : hours;
    else hours = hours === 12 ? 12 : hours + 12;
  } else if (plain) {
    hours = Number(plain[1]);
    minutes = Number(plain[2] ?? 0);
  } else if (compact) {
    hours = Number(compact[1]);
    minutes = Number(compact[2]);
  } else {
    return null;
  }
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** 90 → "1:30", 5 → "0:05", 1500 → "25:00". */
export function formatDuration(minutes: number): string {
  const sign = minutes < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(minutes));
  return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
}

/** Running time for the timer: milliseconds → "1:02:03". */
export function formatElapsed(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Minutes → decimal hours with two places, without float rounding drift: 90 → "1.50" (en), "1,50" (de). */
export function formatDecimalHours(minutes: number, locale: "de" | "en"): string {
  const hundredths = Math.round((Math.trunc(minutes) * 100) / 60);
  const whole = Math.trunc(hundredths / 100);
  const fraction = String(Math.abs(hundredths % 100)).padStart(2, "0");
  return `${whole}${locale === "de" ? "," : "."}${fraction}`;
}
