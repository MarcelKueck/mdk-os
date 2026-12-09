import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, TEST_ACTOR, testContext, testDb, truncateAll } from "@tests/db";
import { defaultSettings, getSetting, getSettings, updateSetting } from ".";
import { settings } from "./schema";

beforeEach(truncateAll);

describe("settings", () => {
  it("start with the defaults from the plan", async () => {
    const values = await getSettings(testDb());
    expect(values).toEqual(defaultSettings());
    expect(values["invoicing.paymentTermDays"]).toBe(14);
    expect(values["invoicing.vatRatePercent"]).toBe("19");
    expect(values["invoicing.roundingRule"]).toBe("up_15");
    expect(values["timer.forgottenAfterHours"]).toBe(10);
  });

  it("store a value and log the previous and new value", async () => {
    const ctx = testContext(new Date("2026-12-09T10:00:00Z"));
    await updateSetting(ctx, "invoicing.paymentTermDays", 30);
    await updateSetting(ctx, "invoicing.paymentTermDays", 21);

    expect(await getSetting(testDb(), "invoicing.paymentTermDays")).toBe(21);
    const rows = await auditRows();
    expect(rows.map((r) => r.payload)).toEqual([
      { before: 14, after: 30 },
      { before: 30, after: 21 },
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({ actor: TEST_ACTOR, entity: "setting", entityId: "invoicing.paymentTermDays" });
    }
  });

  it("reject invalid values without writing anything", async () => {
    await expect(updateSetting(testContext(), "invoicing.paymentTermDays", 1.5)).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await expect(updateSetting(testContext(), "invoicing.vatRatePercent", "19 %")).rejects.toMatchObject({
      code: "VALIDATION",
    });
    expect(await auditRows()).toHaveLength(0);
    expect(await testDb().select().from(settings)).toHaveLength(0);
  });

  it("fall back to the default when a stored value is invalid", async () => {
    await testDb().insert(settings).values({ key: "timer.forgottenAfterHours", value: "ten" });
    expect(await getSetting(testDb(), "timer.forgottenAfterHours")).toBe(10);
  });
});
