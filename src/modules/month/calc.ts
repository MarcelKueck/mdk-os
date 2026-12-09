import { fromHundredths, toHundredths, type Decimal } from "@/lib/decimal";
import type { RoundingRule } from "@/modules/crm/constants";

/**
 * Billing arithmetic. Minutes are integers, money and hours are decimals with
 * two places carried as bigint hundredths: nothing passes through a float.
 *
 * Lexware Office calculates an invoice from what is typed into its form:
 * quantity times unit price per line, rounded to the cent; the line amounts
 * summed per VAT rate; the VAT per rate from that sum, rounded to the cent;
 * gross is net plus VAT. The kit does the same, so its control totals match
 * the totals Lexware shows.
 */

const ROUNDING_STEP: Record<RoundingRule, number> = { none: 1, up_15: 15, up_30: 30, up_60: 60 };

/** Billed minutes: the exact sum rounded up once per project and month. */
export function roundBilledMinutes(minutes: number, rule: RoundingRule): number {
  if (!Number.isInteger(minutes) || minutes < 0) throw new RangeError(`Invalid minutes: ${minutes}`);
  const step = ROUNDING_STEP[rule];
  return Math.ceil(minutes / step) * step;
}

/**
 * Hours with two decimals, as Lexware's quantity: 1260 min → "21.00",
 * 1275 min → "21.25". Without rounding, odd minutes round half up to the
 * hundredth of an hour (1261 min → "21.02"), because that is the quantity
 * Lexware will multiply.
 */
export function minutesToQuantity(minutes: number): Decimal {
  if (!Number.isInteger(minutes) || minutes < 0) throw new RangeError(`Invalid minutes: ${minutes}`);
  return fromHundredths((BigInt(minutes) * 100n + 30n) / 60n);
}

/** Quantity × unit price, rounded half up to the cent: "21.00" × "80.00" → "1680.00". */
export function lineNet(quantity: Decimal, unitPrice: Decimal): Decimal {
  const product = toHundredths(quantity) * toHundredths(unitPrice);
  return fromHundredths(roundDiv(product, 100n));
}

/** VAT on a net amount, rounded half up to the cent: "1680.00" at "19" → "319.20". */
export function vatAmount(net: Decimal, ratePercent: Decimal): Decimal {
  const product = toHundredths(net) * toHundredths(ratePercent);
  return fromHundredths(roundDiv(product, 10_000n));
}

export type InvoiceLine = { net: Decimal; vatRatePercent: Decimal };
export type InvoiceTotals = {
  net: Decimal;
  vat: Decimal;
  gross: Decimal;
  /** VAT per rate, as Lexware lists it. */
  byRate: { ratePercent: Decimal; net: Decimal; vat: Decimal }[];
};

/** Totals of one invoice the way Lexware calculates them: VAT per rate on the summed line amounts. */
export function invoiceTotals(lines: InvoiceLine[]): InvoiceTotals {
  const groups = new Map<string, bigint>();
  for (const line of lines) {
    const rate = fromHundredths(toHundredths(line.vatRatePercent));
    groups.set(rate, (groups.get(rate) ?? 0n) + toHundredths(line.net));
  }
  let net = 0n;
  let vat = 0n;
  const byRate: InvoiceTotals["byRate"] = [];
  for (const [rate, groupNet] of [...groups].toSorted(([a], [b]) => Number(toHundredths(b) - toHundredths(a)))) {
    const groupVat = toHundredths(vatAmount(fromHundredths(groupNet), rate));
    net += groupNet;
    vat += groupVat;
    byRate.push({ ratePercent: rate, net: fromHundredths(groupNet), vat: fromHundredths(groupVat) });
  }
  return { net: fromHundredths(net), vat: fromHundredths(vat), gross: fromHundredths(net + vat), byRate };
}

/** Sum of decimals. */
export function sumDecimals(values: Decimal[]): Decimal {
  return fromHundredths(values.reduce((sum, v) => sum + toHundredths(v), 0n));
}

/** Rounds a non-negative or negative quotient half away from zero. */
function roundDiv(value: bigint, divisor: bigint): bigint {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rounded = (abs + divisor / 2n) / divisor;
  return negative ? -rounded : rounded;
}
