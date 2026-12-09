import { describe, expect, it } from "vitest";
import {
  amountText,
  controlTotalsText,
  germanDate,
  invoiceDateText,
  monthLabel,
  percentText,
  priceText,
  quantityText,
  servicePeriodText,
} from "./format";

describe("kit formats", () => {
  it("writes dates the way the invoice and the Lexware form expect", () => {
    expect(germanDate("2026-09-01")).toBe("01.09.2026");
    expect(invoiceDateText("2026-09-01", "de")).toBe("01.09.2026");
    expect(invoiceDateText("2026-09-01", "en")).toBe("1 September 2026");
    expect(servicePeriodText("2026-08", "de")).toBe("01.08.2026 bis 31.08.2026");
    expect(servicePeriodText("2026-08", "en")).toBe("1 to 31 August 2026");
    expect(servicePeriodText("2028-02", "en")).toBe("1 to 29 February 2028");
    expect(monthLabel("2026-03", "de")).toBe("März 2026");
  });

  it("copies numbers in Lexware's format", () => {
    expect(quantityText("21.00")).toBe("21");
    expect(quantityText("21.25")).toBe("21,25");
    expect(quantityText("21.50")).toBe("21,5");
    expect(quantityText("21.50", "en")).toBe("21.5");
    expect(priceText("80.00")).toBe("80,00");
    expect(priceText("1250.00")).toBe("1250,00");
    expect(priceText("80.00", "en")).toBe("80.00");
    expect(percentText("19.00", "de")).toBe("19 %");
    expect(percentText("19.00", "en")).toBe("19%");
    expect(percentText("0.00", "de")).toBe("0 %");
    expect(amountText("1680.00")).toBe("1.680,00");
  });

  it("writes the control totals", () => {
    expect(controlTotalsText({ net: "1680.00", vat: "319.20", gross: "1999.20" })).toBe(
      "Netto 1.680,00 · USt 319,20 · Brutto 1.999,20",
    );
  });
});
