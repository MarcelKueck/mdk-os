import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, movableClock, testContext, testDb, truncateAll } from "@tests/db";
import type { ServiceContext } from "@/lib/service";
import { createClient, createProject, setProjectArchived } from "@/modules/crm/service";
import { timeEntries } from "./schema";
import {
  continueEntry,
  createEntry,
  deleteEntry,
  duplicateEntry,
  entriesToCsv,
  findOverlaps,
  getRunningTimer,
  groupByWeek,
  lastUsedProjectId,
  listEntries,
  restoreEntry,
  startTimer,
  stopTimer,
  trackedMinutes,
  updateEntry,
} from "./service";

beforeEach(truncateAll);

const at = (iso: string) => new Date(iso);

async function seedProjects(ctx: ServiceContext) {
  const client = await createClient(ctx, {
    name: "4motionsports GmbH",
    invoiceLanguage: "de",
    taxCase: "domestic",
    color: "#5b7bd5",
    defaultHourlyRate: "80",
  });
  const chatbot = await createProject(ctx, {
    clientId: client.id,
    name: "KI-Chatbot- und RAG-System",
    status: "active",
    billableDefault: true,
  });
  const internal = await createClient(ctx, { name: "MDK intern", invoiceLanguage: "de", taxCase: "domestic", color: "#7d8597" });
  const admin = await createProject(ctx, { clientId: internal.id, name: "Verwaltung", status: "active", billableDefault: false });
  return { client, chatbot, internal, admin };
}

async function runningCount() {
  const rows = await testDb().select().from(timeEntries);
  return rows.filter((r) => r.startedAt && !r.endedAt).length;
}

describe("timer", () => {
  it("stops on whole minutes, so start, end and duration agree", async () => {
    const clock = movableClock(at("2026-12-09T08:00:40Z"));
    const ctx = testContext(clock.now);
    const started = await startTimer(ctx, { description: "Kickoff" });
    expect(started.startedAt).toEqual(at("2026-12-09T08:00:40Z"));
    expect(started.localDate).toBe("2026-12-09");

    clock.set("2026-12-09T09:30:10Z");
    const stopped = await stopTimer(ctx);
    expect(stopped.startedAt).toEqual(at("2026-12-09T08:00:00Z"));
    expect(stopped.endedAt).toEqual(at("2026-12-09T09:30:00Z"));
    expect(stopped.durationMinutes).toBe(90);
    expect((await auditRows()).map((r) => r.action)).toEqual(["start", "stop"]);
  });

  it("keeps a single running timer: starting again stops the running one", async () => {
    const clock = movableClock(at("2026-12-09T08:00:00Z"));
    const ctx = testContext(clock.now);
    const first = await startTimer(ctx, { description: "First" });
    clock.advanceMinutes(25);
    const second = await startTimer(ctx, { description: "Second" });

    const rows = await testDb().select().from(timeEntries);
    const firstRow = rows.find((r) => r.id === first.id)!;
    expect(firstRow.endedAt).toEqual(at("2026-12-09T08:25:00Z"));
    expect(firstRow.durationMinutes).toBe(25);
    expect((await getRunningTimer(testDb()))?.id).toBe(second.id);
    expect(await runningCount()).toBe(1);
  });

  it("lets only one of two simultaneous starts win", async () => {
    const ctx = testContext(at("2026-12-09T08:00:00Z"));
    const results = await Promise.allSettled([startTimer(ctx), startTimer(ctx), startTimer(ctx)]);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "TIMER_RUNNING" });
    }
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await runningCount()).toBe(1);
  });

  it("refuses to stop when no timer runs", async () => {
    await expect(stopTimer(testContext())).rejects.toMatchObject({ code: "NO_TIMER_RUNNING" });
  });

  it("takes the billable default from the project", async () => {
    const ctx = testContext(at("2026-12-09T08:00:00Z"));
    const { admin } = await seedProjects(ctx);
    expect((await startTimer(ctx, { projectId: admin.id })).billable).toBe(false);
  });

  it("continues an entry with its project and description", async () => {
    const clock = movableClock(at("2026-12-09T08:00:00Z"));
    const ctx = testContext(clock.now);
    const { chatbot } = await seedProjects(ctx);
    const entry = await createEntry(ctx, { date: "2026-12-08", projectId: chatbot.id, description: "RAG index", duration: "2" });
    const continued = await continueEntry(ctx, entry.id);
    expect(continued).toMatchObject({ projectId: chatbot.id, description: "RAG index", localDate: "2026-12-09" });
    expect(continued.endedAt).toBeNull();
  });

  it("refuses archived projects", async () => {
    const ctx = testContext();
    const { chatbot } = await seedProjects(ctx);
    await setProjectArchived(ctx, chatbot.id, true);
    await expect(startTimer(ctx, { projectId: chatbot.id })).rejects.toMatchObject({ code: "VALIDATION", field: "projectId" });
  });
});

describe("month boundary", () => {
  it("books a timer that runs past midnight into the month it started in", async () => {
    const clock = movableClock(at("2026-11-30T22:45:00Z")); // 23:45 in Berlin, 30 November
    const ctx = testContext(clock.now);
    await startTimer(ctx, { description: "Late fix" });
    clock.set("2026-11-30T23:30:00Z"); // 00:30 in Berlin, 1 December
    const entry = await stopTimer(ctx);

    expect(entry.localDate).toBe("2026-11-30");
    expect(entry.durationMinutes).toBe(45);
    expect(await listEntries(testDb(), { from: "2026-12-01", to: "2026-12-31" })).toHaveLength(0);
    expect(await listEntries(testDb(), { from: "2026-11-01", to: "2026-11-30" })).toHaveLength(1);
  });

  it("books Berlin's first minutes of a month into the new month, although it is still the old month in UTC", async () => {
    const ctx = testContext();
    const entry = await createEntry(ctx, { date: "2026-12-01", start: "00:15", end: "00:45" });
    expect(entry.startedAt).toEqual(at("2026-11-30T23:15:00Z"));
    expect(entry.localDate).toBe("2026-12-01");

    expect((await trackedMinutes(testDb(), { from: "2026-11-01", to: "2026-11-30" })).total).toBe(0);
    expect((await trackedMinutes(testDb(), { from: "2026-12-01", to: "2026-12-31" })).total).toBe(30);
  });

  it("counts New Year's Eve after midnight in January", async () => {
    const ctx = testContext();
    const entry = await createEntry(ctx, { date: "2026-12-31", start: "23:30", end: "00:30" });
    expect(entry.localDate).toBe("2026-12-31");
    expect(entry.durationMinutes).toBe(60);
    expect(entry.endedAt).toEqual(at("2026-12-31T23:30:00Z"));
  });
});

describe("daylight-saving changes", () => {
  it("counts the real time across the spring-forward night", async () => {
    // On 29 March 2026 clocks jump from 02:00 to 03:00.
    const ctx = testContext();
    const entry = await createEntry(ctx, { date: "2026-03-29", start: "01:30", end: "03:30" });
    expect(entry.startedAt).toEqual(at("2026-03-29T00:30:00Z"));
    expect(entry.endedAt).toEqual(at("2026-03-29T01:30:00Z"));
    expect(entry.durationMinutes).toBe(60);
  });

  it("counts the repeated hour in the fall-back night", async () => {
    // On 25 October 2026 clocks go back from 03:00 to 02:00.
    const ctx = testContext();
    const entry = await createEntry(ctx, { date: "2026-10-25", start: "01:30", end: "03:30" });
    expect(entry.startedAt).toEqual(at("2026-10-24T23:30:00Z"));
    expect(entry.endedAt).toEqual(at("2026-10-25T02:30:00Z"));
    expect(entry.durationMinutes).toBe(180);
  });

  it("measures a running timer across the change in real minutes", async () => {
    const clock = movableClock(at("2026-03-29T00:30:00Z")); // 01:30 CET
    const ctx = testContext(clock.now);
    await startTimer(ctx);
    clock.set("2026-03-29T01:30:00Z"); // 03:30 CEST
    const entry = await stopTimer(ctx);
    expect(entry.durationMinutes).toBe(60);
    expect(entry.localDate).toBe("2026-03-29");
  });

  it("keeps wall-clock times when an entry moves onto the change day", async () => {
    const ctx = testContext();
    const entry = await createEntry(ctx, { date: "2026-03-28", start: "09:00", end: "10:00" });
    const moved = await updateEntry(ctx, entry.id, { date: "2026-03-29" });
    expect(moved.startedAt).toEqual(at("2026-03-29T07:00:00Z")); // 09:00 CEST
    expect(moved.endedAt).toEqual(at("2026-03-29T08:00:00Z"));
    expect(moved.durationMinutes).toBe(60);
  });
});

describe("manual entries", () => {
  it("accept start and end, start and duration, or a duration alone", async () => {
    const ctx = testContext();
    const range = await createEntry(ctx, { date: "2026-12-09", start: "9", end: "1030" });
    expect(range).toMatchObject({ durationMinutes: 90, localDate: "2026-12-09" });
    expect(range.startedAt).toEqual(at("2026-12-09T08:00:00Z"));

    const withDuration = await createEntry(ctx, { date: "2026-12-09", start: "14:00", duration: "1,5" });
    expect(withDuration.endedAt).toEqual(at("2026-12-09T14:30:00Z"));

    const durationOnly = await createEntry(ctx, { date: "2026-12-09", duration: "45m" });
    expect(durationOnly).toMatchObject({ startedAt: null, endedAt: null, durationMinutes: 45 });
  });

  it("read an end before the start as the next day", async () => {
    const entry = await createEntry(testContext(), { date: "2026-12-09", start: "22:00", end: "01:00" });
    expect(entry.durationMinutes).toBe(180);
    expect(entry.localDate).toBe("2026-12-09");
  });

  it("explain what is missing or wrong", async () => {
    const ctx = testContext();
    await expect(createEntry(ctx, { date: "2026-12-09" })).rejects.toMatchObject({ code: "VALIDATION", field: "duration" });
    await expect(createEntry(ctx, { date: "2026-12-09", start: "09:00" })).rejects.toMatchObject({ field: "end" });
    await expect(createEntry(ctx, { date: "2026-12-09", duration: "45" })).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ["duration"], message: "duration" })],
    });
    await expect(createEntry(ctx, { date: "2026-02-30", duration: "1" })).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ["date"] })],
    });
  });
});

describe("in-place edits", () => {
  async function timedEntry(ctx: ServiceContext) {
    return createEntry(ctx, { date: "2026-12-09", start: "09:00", end: "10:00", description: "Workshop" });
  }

  it("keep the end when the start changes", async () => {
    const ctx = testContext();
    const entry = await timedEntry(ctx);
    const updated = await updateEntry(ctx, entry.id, { start: "08:30" });
    expect(updated.endedAt).toEqual(at("2026-12-09T09:00:00Z"));
    expect(updated.durationMinutes).toBe(90);
  });

  it("keep the duration when the start moves past the end", async () => {
    const ctx = testContext();
    const entry = await timedEntry(ctx);
    const updated = await updateEntry(ctx, entry.id, { start: "11:00" });
    expect(updated.endedAt).toEqual(at("2026-12-09T11:00:00Z"));
    expect(updated.durationMinutes).toBe(60);
  });

  it("move the end when the duration changes", async () => {
    const ctx = testContext();
    const entry = await timedEntry(ctx);
    const updated = await updateEntry(ctx, entry.id, { duration: "2:15" });
    expect(updated.endedAt).toEqual(at("2026-12-09T10:15:00Z"));
    expect(updated.durationMinutes).toBe(135);
  });

  it("turn a duration-only entry into a timed one when it gets a start", async () => {
    const ctx = testContext();
    const entry = await createEntry(ctx, { date: "2026-12-09", duration: "1:30" });
    const updated = await updateEntry(ctx, entry.id, { start: "13:00" });
    expect(updated.startedAt).toEqual(at("2026-12-09T12:00:00Z"));
    expect(updated.endedAt).toEqual(at("2026-12-09T13:30:00Z"));
  });

  it("apply the new project's billable default", async () => {
    const ctx = testContext();
    const { chatbot, admin } = await seedProjects(ctx);
    const entry = await createEntry(ctx, { date: "2026-12-09", projectId: chatbot.id, duration: "1" });
    expect(entry.billable).toBe(true);
    expect((await updateEntry(ctx, entry.id, { projectId: admin.id })).billable).toBe(false);
    expect((await updateEntry(ctx, entry.id, { billable: true })).billable).toBe(true);
  });

  it("log the changed fields and skip no-op edits", async () => {
    const ctx = testContext();
    const entry = await timedEntry(ctx);
    await updateEntry(ctx, entry.id, { description: "Workshop" });
    await updateEntry(ctx, entry.id, { description: "Workshop RAG" });
    const updates = (await auditRows()).filter((r) => r.action === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]!.payload).toEqual({ before: { description: "Workshop" }, after: { description: "Workshop RAG" } });
  });

  it("allow changing a running timer's start and description, but not its end", async () => {
    const clock = movableClock(at("2026-12-09T09:00:00Z"));
    const ctx = testContext(clock.now);
    const running = await startTimer(ctx);
    const moved = await updateEntry(ctx, running.id, { start: "09:45", description: "Earlier start" });
    expect(moved.startedAt).toEqual(at("2026-12-09T08:45:00Z"));
    expect(moved.endedAt).toBeNull();
    await expect(updateEntry(ctx, running.id, { end: "11:00" })).rejects.toMatchObject({ code: "TIMER_RUNNING" });
    await expect(updateEntry(ctx, running.id, { start: "11:00" })).rejects.toMatchObject({ code: "VALIDATION", field: "start" });
  });

  it("refuse locked entries", async () => {
    const ctx = testContext();
    const entry = await timedEntry(ctx);
    await testDb().update(timeEntries).set({ locked: true }).where(eq(timeEntries.id, entry.id));
    await expect(updateEntry(ctx, entry.id, { description: "x" })).rejects.toMatchObject({ code: "LOCKED" });
    await expect(deleteEntry(ctx, entry.id)).rejects.toMatchObject({ code: "LOCKED" });
  });
});

describe("delete, undo and duplicate", () => {
  it("restores a deleted entry with its id from the audit log", async () => {
    const ctx = testContext();
    const entry = await createEntry(ctx, { date: "2026-12-09", start: "09:00", end: "10:00", description: "Undo me" });
    await deleteEntry(ctx, entry.id);
    expect(await listEntries(testDb())).toHaveLength(0);

    const restored = await restoreEntry(ctx, entry.id);
    expect(restored).toMatchObject({ id: entry.id, description: "Undo me", durationMinutes: 60 });
    expect(restored.startedAt).toEqual(entry.startedAt);
    await expect(restoreEntry(ctx, entry.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await auditRows()).map((r) => r.action)).toEqual(["create", "delete", "restore"]);
  });

  it("duplicates finished entries only", async () => {
    const clock = movableClock(at("2026-12-09T09:00:00Z"));
    const ctx = testContext(clock.now);
    const entry = await createEntry(ctx, { date: "2026-12-08", start: "09:00", end: "10:00", description: "Twice" });
    const copy = await duplicateEntry(ctx, entry.id);
    expect(copy.id).not.toBe(entry.id);
    expect(copy).toMatchObject({ description: "Twice", durationMinutes: 60, localDate: "2026-12-08" });
    const running = await startTimer(ctx);
    await expect(duplicateEntry(ctx, running.id)).rejects.toMatchObject({ code: "TIMER_RUNNING" });
  });
});

describe("list", () => {
  it("groups by week and day with totals, newest first, without the running timer", async () => {
    const ctx = testContext(at("2026-12-09T12:00:00Z"));
    await createEntry(ctx, { date: "2026-12-07", duration: "2" }); // Monday
    await createEntry(ctx, { date: "2026-12-09", start: "08:00", end: "09:30" }); // Wednesday
    await createEntry(ctx, { date: "2026-12-09", duration: "0:30" });
    await createEntry(ctx, { date: "2026-12-06", duration: "1" }); // Sunday of the week before
    await startTimer(ctx);

    const weeks = groupByWeek(await listEntries(testDb()));
    expect(weeks.map((w) => [w.start, w.totalMinutes])).toEqual([
      ["2026-12-07", 240],
      ["2026-11-30", 60],
    ]);
    expect(weeks[0]!.days.map((d) => [d.date, d.totalMinutes])).toEqual([
      ["2026-12-09", 120],
      ["2026-12-07", 120],
    ]);
  });

  it("filters by client, project and billable", async () => {
    const ctx = testContext();
    const { client, chatbot, admin } = await seedProjects(ctx);
    await createEntry(ctx, { date: "2026-12-09", projectId: chatbot.id, duration: "1" });
    await createEntry(ctx, { date: "2026-12-09", projectId: admin.id, duration: "2" });
    await createEntry(ctx, { date: "2026-12-09", duration: "3" });

    expect(await listEntries(testDb(), { clientId: client.id })).toHaveLength(1);
    expect(await listEntries(testDb(), { projectId: admin.id })).toHaveLength(1);
    expect((await listEntries(testDb(), { billable: "no" })).map((e) => e.durationMinutes)).toEqual([120]);
    expect(await lastUsedProjectId(testDb())).toBe(admin.id);
  });

  it("flags overlapping entries", () => {
    const entry = (id: string, start: string, end: string) => ({ id, startedAt: at(start), endedAt: at(end) });
    const overlaps = findOverlaps([
      entry("a", "2026-12-09T08:00:00Z", "2026-12-09T10:00:00Z"),
      entry("b", "2026-12-09T09:00:00Z", "2026-12-09T09:30:00Z"),
      entry("c", "2026-12-09T10:00:00Z", "2026-12-09T11:00:00Z"),
      entry("d", "2026-12-09T10:30:00Z", "2026-12-09T12:00:00Z"),
    ]);
    expect([...overlaps].sort()).toEqual(["a", "b", "c", "d"]);
    expect(findOverlaps([entry("x", "2026-12-09T08:00:00Z", "2026-12-09T09:00:00Z"), entry("y", "2026-12-09T09:00:00Z", "2026-12-09T10:00:00Z")]).size).toBe(0);
  });
});

describe("CSV export", () => {
  it("writes German CSV with semicolons, decimal commas and safe text", async () => {
    const ctx = testContext();
    const { chatbot } = await seedProjects(ctx);
    await createEntry(ctx, { date: "2026-12-09", projectId: chatbot.id, start: "09:00", end: "10:30", description: "=Formel; mit Semikolon" });
    const csv = entriesToCsv(await listEntries(testDb()), "de");
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(csv.startsWith("﻿")).toBe(true);
    expect(lines[0]).toBe("Datum;Start;Ende;Dauer (h:mm);Dauer (Stunden);Kunde;Projekt;Beschreibung;Abrechenbar;Abgerechnet");
    expect(lines[1]).toBe(
      `09.12.2026;09:00;10:30;1:30;1,50;4motionsports GmbH;KI-Chatbot- und RAG-System;"'=Formel; mit Semikolon";ja;nein`,
    );
  });
});
