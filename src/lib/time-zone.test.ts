import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  fromLocal,
  isPeriod,
  isPlainDate,
  isPlainTime,
  periodOf,
  periodRange,
  startOfWeek,
  toLocalDate,
  toLocalTime,
  today,
  weekday,
  zoneOffsetMinutes,
} from "./time-zone";

const HOUR = 3_600_000;

describe("Europe/Berlin conversion", () => {
  it("runs in a machine time zone that is neither UTC nor Berlin", () => {
    // Set in vitest.config.mts, so code that relies on local time fails here.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("America/New_York");
  });

  it("is one hour ahead of UTC in winter and two in summer", () => {
    expect(zoneOffsetMinutes(new Date("2026-01-15T12:00:00Z"))).toBe(60);
    expect(zoneOffsetMinutes(new Date("2026-07-15T12:00:00Z"))).toBe(120);
  });

  it("round-trips ordinary wall times", () => {
    const instant = fromLocal("2026-05-04", "09:15");
    expect(instant.toISOString()).toBe("2026-05-04T07:15:00.000Z");
    expect(toLocalDate(instant)).toBe("2026-05-04");
    expect(toLocalTime(instant)).toBe("09:15");
  });

  describe("spring forward on 29 March 2026", () => {
    it("jumps from 01:59 to 03:00", () => {
      expect(toLocalTime(new Date("2026-03-29T00:59:00Z"))).toBe("01:59");
      expect(toLocalTime(new Date("2026-03-29T01:00:00Z"))).toBe("03:00");
    });

    it("moves a skipped wall time forward by the gap", () => {
      const instant = fromLocal("2026-03-29", "02:30");
      expect(instant.toISOString()).toBe("2026-03-29T01:30:00.000Z");
      expect(toLocalTime(instant)).toBe("03:30");
    });

    it("has a 23-hour day", () => {
      const span = fromLocal("2026-03-30", "00:00").getTime() - fromLocal("2026-03-29", "00:00").getTime();
      expect(span / HOUR).toBe(23);
    });
  });

  describe("fall back on 25 October 2026", () => {
    it("shows the repeated hour twice", () => {
      expect(toLocalTime(new Date("2026-10-25T00:30:00Z"))).toBe("02:30");
      expect(toLocalTime(new Date("2026-10-25T01:30:00Z"))).toBe("02:30");
    });

    it("resolves an ambiguous wall time to its first occurrence", () => {
      expect(fromLocal("2026-10-25", "02:30").toISOString()).toBe("2026-10-25T00:30:00.000Z");
    });

    it("has a 25-hour day", () => {
      const span = fromLocal("2026-10-26", "00:00").getTime() - fromLocal("2026-10-25", "00:00").getTime();
      expect(span / HOUR).toBe(25);
    });
  });
});

describe("local dates", () => {
  it("assigns late-evening UTC instants to the next Berlin day", () => {
    expect(toLocalDate(new Date("2026-11-30T23:30:00Z"))).toBe("2026-12-01");
    expect(toLocalDate(new Date("2026-06-30T22:30:00Z"))).toBe("2026-07-01");
    expect(toLocalDate(new Date("2026-06-30T21:59:00Z"))).toBe("2026-06-30");
  });

  it("puts the first minutes of New Year's Day into the new month", () => {
    const instant = new Date("2026-12-31T23:15:00Z");
    expect(toLocalDate(instant)).toBe("2027-01-01");
    expect(periodOf(toLocalDate(instant))).toBe("2027-01");
  });

  it("takes today from Berlin, not from the machine's time zone", () => {
    // Tests run with TZ=America/New_York, where this instant is still 28 February.
    expect(today(new Date("2026-02-28T23:30:00Z"))).toBe("2026-03-01");
  });
});

describe("plain dates", () => {
  it("validates dates, times and months", () => {
    expect(isPlainDate("2028-02-29")).toBe(true);
    expect(isPlainDate("2026-02-29")).toBe(false);
    expect(isPlainDate("2026-13-01")).toBe(false);
    expect(isPlainDate("26-01-01")).toBe(false);
    expect(isPlainTime("9:05")).toBe(true);
    expect(isPlainTime("23:59")).toBe(true);
    expect(isPlainTime("24:00")).toBe(false);
    expect(isPeriod("2026-12")).toBe(true);
    expect(isPeriod("2026-00")).toBe(false);
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("starts weeks on Monday unless told otherwise", () => {
    expect(weekday("2026-12-09")).toBe(3);
    expect(startOfWeek("2026-12-09")).toBe("2026-12-07");
    expect(startOfWeek("2026-12-13")).toBe("2026-12-07");
    expect(startOfWeek("2026-12-13", 0)).toBe("2026-12-13");
    expect(startOfWeek("2027-01-01")).toBe("2026-12-28");
  });

  it("counts calendar days across daylight-saving changes", () => {
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween("2026-10-26", "2026-10-24")).toBe(-2);
  });

  it("gives month ranges, leap years included", () => {
    expect(periodRange("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(periodRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(() => periodRange("2026-13")).toThrow(RangeError);
  });
});
