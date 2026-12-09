import type { PlainDate } from "@/lib/time-zone";

/**
 * A plain date as an instant for Intl formatting. Noon UTC is the same
 * calendar day in Europe/Berlin, so formatting with the app's time zone shows
 * the right date.
 */
export function plainDateInstant(date: PlainDate): Date {
  return new Date(`${date}T12:00:00Z`);
}
