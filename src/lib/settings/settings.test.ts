import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, TEST_ACTOR, testContext, testDb, truncateAll } from "@tests/db";
import { defaultSettings, getSetting, getSettings, parseSettingsForm, updateSetting, updateSettings } from ".";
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

  it("read form values: ticked boxes, numbers, decimal commas and enums", () => {
    expect(
      parseSettingsForm(["monthEnd.sendEmail", "monthEnd.attachCsv", "monthEnd.sendDay", "monthEnd.recipient"], {
        "monthEnd.sendEmail": "on",
        "monthEnd.sendDay": " 3 ",
        "monthEnd.recipient": " office@example.com ",
      }),
    ).toEqual({ "monthEnd.sendEmail": true, "monthEnd.attachCsv": false, "monthEnd.sendDay": 3, "monthEnd.recipient": "office@example.com" });
    expect(parseSettingsForm(["invoicing.vatRatePercent"], { "invoicing.vatRatePercent": "7,5" })).toEqual({ "invoicing.vatRatePercent": "7.5" });
    expect(parseSettingsForm(["invoicing.vatRatePercent"], { "invoicing.vatRatePercent": "19,00" })).toEqual({ "invoicing.vatRatePercent": "19" });
    expect(parseSettingsForm(["timer.weekStartsOn", "ai.model"], { "timer.weekStartsOn": "0", "ai.model": "" })).toEqual({
      "timer.weekStartsOn": 0,
      "ai.model": "",
    });

    const reason = (keys: string[], form: Record<string, string>) => {
      try {
        parseSettingsForm(keys, form);
        return null;
      } catch (error) {
        return error as { code: string; field?: string; details?: { reason?: string } };
      }
    };
    expect(reason(["monthEnd.sendDay"], { "monthEnd.sendDay": "29" })).toMatchObject({ code: "VALIDATION", field: "monthEnd.sendDay", details: { reason: "range" } });
    expect(reason(["monthEnd.sendDay"], { "monthEnd.sendDay": "" })).toMatchObject({ details: { reason: "required" } });
    expect(reason(["monthEnd.sendDay"], { "monthEnd.sendDay": "1.5" })).toMatchObject({ details: { reason: "invalid" } });
    expect(reason(["monthEnd.recipient"], { "monthEnd.recipient": "nobody" })).toMatchObject({ field: "monthEnd.recipient", details: { reason: "invalid" } });
    expect(reason(["invoicing.vatRatePercent"], { "invoicing.vatRatePercent": "19 %" })).toMatchObject({ details: { reason: "decimal" } });
    expect(reason(["invoicing.unitLabelDe"], { "invoicing.unitLabelDe": "x".repeat(41) })).toMatchObject({ details: { reason: "tooLong" } });
    expect(reason(["invoicing.roundingRule"], { "invoicing.roundingRule": "up_5" })).toMatchObject({ details: { reason: "invalid" } });
    expect(reason(["nope"], {})).toMatchObject({ code: "VALIDATION" });
  });

  it("save several values at once and log only the ones that changed", async () => {
    const ctx = testContext(new Date("2026-12-09T10:00:00Z"));
    expect(await updateSettings(ctx, { "invoicing.paymentTermDays": 14, "invoicing.vatRatePercent": "7", "ai.autoGenerate": false })).toEqual([
      "invoicing.vatRatePercent",
      "ai.autoGenerate",
    ]);
    expect(await getSettings(testDb())).toMatchObject({ "invoicing.paymentTermDays": 14, "invoicing.vatRatePercent": "7", "ai.autoGenerate": false });
    expect((await auditRows()).map((r) => [r.entityId, r.payload])).toEqual([
      ["invoicing.vatRatePercent", { before: "19", after: "7" }],
      ["ai.autoGenerate", { before: true, after: false }],
    ]);
    expect(await updateSettings(ctx, { "invoicing.vatRatePercent": "7" })).toEqual([]);
    await expect(updateSettings(ctx, { "invoicing.paymentTermDays": -1 })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("read back strings that look like numbers", async () => {
    await updateSetting(testContext(), "invoicing.vatRatePercent", "7.5");
    expect(await getSetting(testDb(), "invoicing.vatRatePercent")).toBe("7.5");
    expect((await getSettings(testDb()))["invoicing.vatRatePercent"]).toBe("7.5");
  });

  it("fall back to the default when a stored value is invalid", async () => {
    await testDb().insert(settings).values({ key: "timer.forgottenAfterHours", value: "ten" });
    expect(await getSetting(testDb(), "timer.forgottenAfterHours")).toBe(10);
  });
});
