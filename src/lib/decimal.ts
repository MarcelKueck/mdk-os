/**
 * Money, rates and hour budgets travel as decimal strings with two places, the
 * way Postgres `numeric` returns them ("80.00"). Arithmetic uses bigint
 * hundredths, so an amount never passes through a float.
 */
export type Decimal = string;
type NumberLocale = "de" | "en";

const INPUT = /^(\d{1,10})(?:[.,](\d{1,2}))?$/;

/**
 * Form input to a decimal: "80", "80,5" and "80.50" all become "80.50".
 * Thousand separators, signs and more than two decimals are rejected rather
 * than guessed, so "1.680" can never turn into 1.68.
 */
export function parseDecimalInput(input: string): Decimal | null {
  const match = INPUT.exec(input.trim());
  if (!match) return null;
  const whole = match[1]!.replace(/^0+(?=\d)/, "");
  const fraction = (match[2] ?? "").padEnd(2, "0");
  return `${whole}.${fraction}`;
}

/** "80.00" → 8000n. More than two decimals round half up. */
export function toHundredths(value: Decimal): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) throw new RangeError(`Not a decimal: ${value}`);
  const digits = (match[3] ?? "").padEnd(3, "0");
  let hundredths = BigInt(match[2]!) * 100n + BigInt(digits.slice(0, 2));
  if (Number(digits[2]) >= 5) hundredths += 1n;
  return match[1] === "-" ? -hundredths : hundredths;
}

/** 8000n → "80.00". */
export function fromHundredths(value: bigint): Decimal {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  return `${negative ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

/** "1680.00" → "1.680,00" (de) or "1,680.00" (en). */
export function formatDecimal(value: Decimal, locale: NumberLocale): string {
  const hundredths = toHundredths(value);
  const negative = hundredths < 0n;
  const abs = negative ? -hundredths : hundredths;
  const [group, point] = locale === "de" ? [".", ","] : [",", "."];
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${negative ? "-" : ""}${whole}${point}${(abs % 100n).toString().padStart(2, "0")}`;
}

/** "80.00" → "80,00 €" (de) or "€80.00" (en). */
export function formatMoney(value: Decimal, locale: NumberLocale): string {
  const amount = formatDecimal(value, locale);
  return locale === "de" ? `${amount} €` : `€${amount}`;
}

/** For an input field: "80.00" → "80,00" in German, "80.00" in English, no grouping. */
export function decimalToInput(value: Decimal | null | undefined, locale: NumberLocale): string {
  if (value === null || value === undefined) return "";
  const plain = fromHundredths(toHundredths(value));
  return locale === "de" ? plain.replace(".", ",") : plain;
}
