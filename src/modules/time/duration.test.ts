import { describe, expect, it } from "vitest";
import { formatDecimalHours, formatDuration, formatElapsed, parseDuration, parseTimeOfDay } from "./duration";

describe("parseDuration", () => {
  it.each([
    ["1:30", 90],
    ["0:45", 45],
    ["10:00", 600],
    ["1:30:29", 90],
    ["1:30:30", 91],
    ["1.5", 90],
    ["1,5", 90],
    ["1,25", 75],
    ["0.1", 6],
    ["2", 120],
    ["90m", 90],
    ["90 min", 90],
    ["2h", 120],
    ["1h30", 90],
    ["1h 30m", 90],
    ["1,5h", 90],
    [" 1:30 ", 90],
  ])("reads %j as %i minutes", (input, minutes) => {
    expect(parseDuration(input)).toBe(minutes);
  });

  it.each(["", "abc", "1:7", "1:60", "-1", "1,5h30", "1h75", "1.555", "1:30pm"])("rejects %j", (input) => {
    expect(parseDuration(input)).toBeNull();
  });
});

describe("parseTimeOfDay", () => {
  it.each([
    ["9", "09:00"],
    ["930", "09:30"],
    ["0930", "09:30"],
    ["9:30", "09:30"],
    ["9.30", "09:30"],
    ["21:15", "21:15"],
    ["2359", "23:59"],
    ["0:00", "00:00"],
    ["9:30 pm", "21:30"],
    ["12am", "00:00"],
    ["12pm", "12:00"],
  ])("reads %j as %s", (input, time) => {
    expect(parseTimeOfDay(input)).toBe(time);
  });

  it.each(["", "24:00", "960", "13pm", "9:5", "ab:cd"])("rejects %j", (input) => {
    expect(parseTimeOfDay(input)).toBeNull();
  });
});

describe("formatting", () => {
  it("shows durations as h:mm", () => {
    expect(formatDuration(90)).toBe("1:30");
    expect(formatDuration(5)).toBe("0:05");
    expect(formatDuration(1500)).toBe("25:00");
    expect(formatDuration(0)).toBe("0:00");
  });

  it("shows the running time with seconds", () => {
    expect(formatElapsed(0)).toBe("0:00:00");
    expect(formatElapsed(3_723_000)).toBe("1:02:03");
  });

  it("shows decimal hours without float drift", () => {
    expect(formatDecimalHours(90, "de")).toBe("1,50");
    expect(formatDecimalHours(1260, "en")).toBe("21.00");
    expect(formatDecimalHours(20, "en")).toBe("0.33");
    expect(formatDecimalHours(10, "de")).toBe("0,17");
  });
});
