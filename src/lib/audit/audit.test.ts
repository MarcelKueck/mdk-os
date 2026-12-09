import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, testDb, truncateAll } from "@tests/db";
import { diff, writeAudit } from ".";

beforeEach(truncateAll);

describe("writeAudit", () => {
  it("stores actor, entity and a JSON payload", async () => {
    await writeAudit(testDb(), "user-1", {
      action: "update",
      entity: "client",
      entityId: "c1",
      payload: { at: new Date("2026-12-01T10:00:00Z"), rate: "80.00" },
    });
    const [row] = await auditRows();
    expect(row).toMatchObject({
      action: "update",
      entity: "client",
      entityId: "c1",
      actor: "user-1",
      payload: { at: "2026-12-01T10:00:00.000Z", rate: "80.00" },
    });
  });

  it("rolls back together with the change it describes", async () => {
    await expect(
      testDb().transaction(async (tx) => {
        await writeAudit(tx, "user-1", { action: "create", entity: "client" });
        throw new Error("change failed");
      }),
    ).rejects.toThrow("change failed");
    expect(await auditRows()).toHaveLength(0);
  });
});

describe("diff", () => {
  const before = { name: "Kürschners", rate: "80.00", updatedAt: new Date("2026-12-01T10:00:00Z") };

  it("keeps only the fields that changed", () => {
    expect(diff(before, { name: "Kürschners", rate: "90.00" })).toEqual({
      before: { rate: "80.00" },
      after: { rate: "90.00" },
    });
  });

  it("returns null when nothing changed and ignores updatedAt", () => {
    expect(diff(before, { name: "Kürschners", updatedAt: new Date() })).toBeNull();
  });

  it("compares dates by value", () => {
    const at = { startedAt: new Date("2026-12-01T08:00:00Z") };
    expect(diff(at, { startedAt: new Date("2026-12-01T08:00:00Z") })).toBeNull();
    expect(diff(at, { startedAt: new Date("2026-12-01T08:15:00Z") })).not.toBeNull();
  });
});
