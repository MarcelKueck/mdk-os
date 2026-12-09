import { formatDecimal, fromHundredths, toHundredths, type Decimal } from "@/lib/decimal";
import type { Language } from "@/lib/languages";
import { periodRange, type Period, type PlainDate } from "@/lib/time-zone";

/**
 * Text formats of the invoice kit. Values that go into a Lexware form field
 * always use the German format the form expects ("21", "80,00",
 * "01.09.2026"); the brick texts follow the invoice language. Client-safe.
 */

const MONTHS: Record<Language, readonly string[]> = {
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

export function monthName(period: Period, language: Language): string {
  return MONTHS[language][Number(period.slice(5, 7)) - 1]!;
}

/** "August 2026". */
export function monthLabel(period: Period, language: Language): string {
  return `${monthName(period, language)} ${period.slice(0, 4)}`;
}

/** "01.09.2026", the format of Lexware's date fields. */
export function germanDate(date: PlainDate): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`;
}

/** "01.09.2026" in German, "1 September 2026" in English. */
export function invoiceDateText(date: PlainDate, language: Language): string {
  if (language === "de") return germanDate(date);
  return `${Number(date.slice(8, 10))} ${MONTHS.en[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
}

/** "01.08.2026 bis 31.08.2026" or "1 to 31 August 2026". */
export function servicePeriodText(period: Period, language: Language): string {
  const { from, to } = periodRange(period);
  if (language === "de") return `${germanDate(from)} bis ${germanDate(to)}`;
  return `1 to ${Number(to.slice(8, 10))} ${monthLabel(period, "en")}`;
}

/**
 * A quantity for Lexware: whole hours without decimals ("21"), otherwise
 * with as many decimals as needed ("21,25", "21,5").
 */
export function quantityText(quantity: Decimal, language: Language = "de"): string {
  const plain = fromHundredths(toHundredths(quantity)).replace(/\.?0+$/, "");
  return language === "de" ? plain.replace(".", ",") : plain;
}

/** A unit price for Lexware's form: two decimals, no thousands separator ("80,00"). */
export function priceText(value: Decimal, language: Language = "de"): string {
  const plain = fromHundredths(toHundredths(value));
  return language === "de" ? plain.replace(".", ",") : plain;
}

/** "19 %" in German, "19%" in English. */
export function percentText(rate: Decimal, language: Language): string {
  const plain = quantityText(rate, language);
  return language === "de" ? `${plain} %` : `${plain}%`;
}

/** An amount with thousands separators, as Lexware shows totals: "1.680,00". */
export function amountText(value: Decimal, language: Language = "de"): string {
  return formatDecimal(value, language);
}

/** "Netto 1.680,00 · USt 319,20 · Brutto 1.999,20", the same in both languages. */
export function controlTotalsText(totals: { net: Decimal; vat: Decimal; gross: Decimal }): string {
  return `Netto ${amountText(totals.net)} · USt ${amountText(totals.vat)} · Brutto ${amountText(totals.gross)}`;
}
