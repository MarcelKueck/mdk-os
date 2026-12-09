import { describe, expect, it } from "vitest";
import { invoiceTotals, lineNet, minutesToQuantity, roundBilledMinutes, sumDecimals, vatAmount } from "./calc";

describe("billed minutes", () => {
  it("rounds up once, to the step of the rule", () => {
    expect(roundBilledMinutes(1253, "up_15")).toBe(1260);
    expect(roundBilledMinutes(1260, "up_15")).toBe(1260);
    expect(roundBilledMinutes(1261, "up_15")).toBe(1275);
    expect(roundBilledMinutes(61, "up_30")).toBe(90);
    expect(roundBilledMinutes(61, "up_60")).toBe(120);
    expect(roundBilledMinutes(61, "none")).toBe(61);
    expect(roundBilledMinutes(0, "up_15")).toBe(0);
  });

  it("rejects what is not whole minutes", () => {
    expect(() => roundBilledMinutes(1.5, "up_15")).toThrow(RangeError);
    expect(() => roundBilledMinutes(-1, "up_15")).toThrow(RangeError);
  });
});

describe("quantity", () => {
  it("turns minutes into hours with two decimals", () => {
    expect(minutesToQuantity(1260)).toBe("21.00");
    expect(minutesToQuantity(1275)).toBe("21.25");
    expect(minutesToQuantity(20)).toBe("0.33");
    expect(minutesToQuantity(40)).toBe("0.67");
    // Half a hundredth rounds up: 0.3 min = 0.005 h.
    expect(minutesToQuantity(1261)).toBe("21.02");
  });
});

describe("amounts", () => {
  it("multiplies quantity and price, rounded to the cent", () => {
    expect(lineNet("21.00", "80.00")).toBe("1680.00");
    expect(lineNet("0.33", "95.00")).toBe("31.35");
    expect(lineNet("1.25", "0.99")).toBe("1.24");
    expect(lineNet("1.50", "0.99")).toBe("1.49");
  });

  it("calculates VAT on the net amount, half up", () => {
    expect(vatAmount("1680.00", "19")).toBe("319.20");
    expect(vatAmount("0.50", "19")).toBe("0.10");
    expect(vatAmount("0.02", "19")).toBe("0.00");
    expect(vatAmount("1000.00", "0")).toBe("0.00");
  });

  it("totals an invoice the way Lexware does: VAT on the summed nets per rate", () => {
    // RE0005: 21 hours at 80 €.
    expect(invoiceTotals([{ net: "1680.00", vatRatePercent: "19" }])).toEqual({
      net: "1680.00",
      vat: "319.20",
      gross: "1999.20",
      byRate: [{ ratePercent: "19.00", net: "1680.00", vat: "319.20" }],
    });
    // Two lines whose VAT, rounded line by line, would be 0.10 + 0.10.
    const totals = invoiceTotals([
      { net: "0.50", vatRatePercent: "19" },
      { net: "0.50", vatRatePercent: "19.00" },
    ]);
    expect(totals.vat).toBe("0.19");
    expect(totals.gross).toBe("1.19");
    expect(totals.byRate).toHaveLength(1);
  });

  it("keeps rates apart and has no VAT for reverse charge", () => {
    const totals = invoiceTotals([
      { net: "100.00", vatRatePercent: "7" },
      { net: "200.00", vatRatePercent: "19" },
    ]);
    expect(totals.byRate.map((r) => r.ratePercent)).toEqual(["19.00", "7.00"]);
    expect(totals.vat).toBe("45.00");
    expect(invoiceTotals([{ net: "960.00", vatRatePercent: "0" }])).toMatchObject({ net: "960.00", vat: "0.00", gross: "960.00" });
  });

  it("sums decimals exactly", () => {
    expect(sumDecimals(["0.10", "0.20", "1680.00"])).toBe("1680.30");
    expect(sumDecimals([])).toBe("0.00");
  });
});
