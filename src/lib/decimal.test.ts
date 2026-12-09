import { describe, expect, it } from "vitest";
import { decimalToInput, formatDecimal, formatMoney, fromHundredths, parseDecimalInput, toHundredths } from "./decimal";

describe("decimals", () => {
  it.each([
    ["80", "80.00"],
    ["80,5", "80.50"],
    ["80.00", "80.00"],
    ["007", "7.00"],
    [" 1680,25 ", "1680.25"],
  ])("parses %j as %s", (input, expected) => {
    expect(parseDecimalInput(input)).toBe(expected);
  });

  it.each(["", "abc", "1.680,00", "1.680", "-5", "80,001", "8 0"])("rejects %j", (input) => {
    expect(parseDecimalInput(input)).toBeNull();
  });

  it("computes in hundredths without floats", () => {
    expect(toHundredths("80.00")).toBe(8000n);
    expect(toHundredths("0.125")).toBe(13n);
    expect(fromHundredths(8000n * 21n)).toBe("1680.00");
    expect(fromHundredths(-5n)).toBe("-0.05");
  });

  it("formats for German and English", () => {
    expect(formatDecimal("1680.00", "de")).toBe("1.680,00");
    expect(formatDecimal("1999.2", "en")).toBe("1,999.20");
    expect(formatMoney("80.00", "de")).toBe("80,00 €");
    expect(formatMoney("80.00", "en")).toBe("€80.00");
    expect(decimalToInput("80.00", "de")).toBe("80,00");
    expect(decimalToInput(null, "de")).toBe("");
  });
});
