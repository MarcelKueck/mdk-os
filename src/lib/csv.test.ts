import { describe, expect, it } from "vitest";
import { csvField, detectDelimiter, parseCsv, toCsv } from "./csv";

describe("csv", () => {
  it("parses quoted fields with separators, quotes and line breaks", () => {
    const text = '﻿a,b,c\r\n"x, y","say ""hi""","two\nlines"\r\n\r\n1,,3\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "two\nlines"],
      ["1", "", "3"],
    ]);
  });

  it("detects semicolons", () => {
    expect(detectDelimiter('"Projekt";"Kunde";"Beschreibung"\n')).toBe(";");
    expect(detectDelimiter('"A, B",C\n')).toBe(",");
  });

  it("quotes when needed and defuses formulas in text", () => {
    expect(csvField("plain", ";")).toBe("plain");
    expect(csvField("a;b", ";")).toBe('"a;b"');
    expect(csvField('say "hi"', ",")).toBe('"say ""hi"""');
    expect(csvField("=SUM(A1)", ",", { text: true })).toBe("'=SUM(A1)");
    expect(csvField("-5", ",")).toBe("-5");
    expect(toCsv([["a", "b"]], ",")).toBe("a,b\r\n");
  });
});
