import { describe, expect, it } from "vitest";
import { addMonths, formatDateInput, monthGrid, parseDateInput } from "./calendar";
import { weekday } from "./time-zone";

describe("monthGrid", () => {
  it("starts on the Monday on or before the 1st and shows six weeks", () => {
    // December 2026 starts on a Tuesday.
    const days = monthGrid("2026-12");
    expect(days).toHaveLength(42);
    expect(days[0]).toBe("2026-11-30");
    expect(weekday(days[0]!)).toBe(1);
    expect(days[1]).toBe("2026-12-01");
    expect(days[41]).toBe("2027-01-10");
  });

  it("starts on the 1st when the month begins on the first weekday", () => {
    expect(monthGrid("2026-06")[0]).toBe("2026-06-01"); // a Monday
    expect(monthGrid("2026-11", 0)[0]).toBe("2026-11-01"); // a Sunday
  });

  it("can start on Sunday", () => {
    const days = monthGrid("2026-12", 0);
    expect(days[0]).toBe("2026-11-29");
    expect(weekday(days[0]!)).toBe(0);
  });

  it("covers a February that fits in four weeks", () => {
    // February 2027 runs from Monday the 1st to Sunday the 28th.
    const days = monthGrid("2027-02");
    expect(days[0]).toBe("2027-02-01");
    expect(days[27]).toBe("2027-02-28");
    expect(days[41]).toBe("2027-03-14");
  });
});

describe("addMonths", () => {
  it("keeps the day", () => {
    expect(addMonths("2026-12-09", 1)).toBe("2027-01-09");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(addMonths("2026-03-31", 12)).toBe("2027-03-31");
  });

  it("uses the last day of a shorter month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-05-31", -1)).toBe("2026-04-30");
  });
});

describe("parseDateInput", () => {
  const ref = "2026-12-09";

  it("reads German dates, day first", () => {
    expect(parseDateInput("9.12.2026", ref)).toBe("2026-12-09");
    expect(parseDateInput("09.12.2026", ref)).toBe("2026-12-09");
    expect(parseDateInput("1.2.27", ref)).toBe("2027-02-01");
    expect(parseDateInput(" 24.12. ", ref)).toBe("2026-12-24");
    expect(parseDateInput("24.12", ref)).toBe("2026-12-24");
  });

  it("fills in the month and year from the reference", () => {
    expect(parseDateInput("3", ref)).toBe("2026-12-03");
    expect(parseDateInput("3.", ref)).toBe("2026-12-03");
    expect(parseDateInput("3.1.", ref)).toBe("2026-01-03");
  });

  it("reads digits only", () => {
    expect(parseDateInput("0912", ref)).toBe("2026-12-09");
    expect(parseDateInput("010227", ref)).toBe("2027-02-01");
    expect(parseDateInput("01022027", ref)).toBe("2027-02-01");
  });

  it("accepts commas, slashes and spaces as separators", () => {
    expect(parseDateInput("9,12,2026", ref)).toBe("2026-12-09");
    expect(parseDateInput("9/12/2026", ref)).toBe("2026-12-09");
    expect(parseDateInput("9. 12. 2026", ref)).toBe("2026-12-09");
    expect(parseDateInput("9 12", ref)).toBe("2026-12-09");
  });

  it("reads ISO dates", () => {
    expect(parseDateInput("2026-12-09", ref)).toBe("2026-12-09");
    expect(parseDateInput("2027-1-5", ref)).toBe("2027-01-05");
  });

  it("rejects dates that do not exist and anything else", () => {
    for (const text of ["", "31.2.2026", "29.2.2027", "0.12.", "32.1.", "1.13.", "2026", "12345", "9..12", "morgen", "2026-02-30"]) {
      expect(parseDateInput(text, ref), text).toBeNull();
    }
    expect(parseDateInput("29.2.2028", ref)).toBe("2028-02-29");
  });
});

describe("formatDateInput", () => {
  it("shows German dates day first and English ones as ISO", () => {
    expect(formatDateInput("2026-12-09", "de")).toBe("09.12.2026");
    expect(formatDateInput("2026-12-09", "en")).toBe("2026-12-09");
  });

  it("round-trips through parseDateInput", () => {
    for (const date of ["2026-01-01", "2026-12-31", "2028-02-29"]) {
      expect(parseDateInput(formatDateInput(date, "de"), "2000-01-01")).toBe(date);
      expect(parseDateInput(formatDateInput(date, "en"), "2000-01-01")).toBe(date);
    }
  });
});
