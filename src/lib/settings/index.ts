import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { DbOrTx } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { parseDecimalInput } from "@/lib/decimal";
import { ServiceError, type ServiceContext } from "@/lib/service";
import { settings } from "./schema";

/**
 * Typed settings with the defaults from the plan. A key without a row in the
 * settings table uses its default. The settings page edits all of them.
 */
const definitions = {
  "monthEnd.sendEmail": { schema: z.boolean(), default: true },
  "monthEnd.recipient": { schema: z.email(), default: "marcel@marcelkueck.dev" },
  /** Day of the following month the summary goes out, in the morning run (07:00). */
  "monthEnd.sendDay": { schema: z.number().int().min(1).max(28), default: 1 },
  "monthEnd.includeInvoiceTexts": { schema: z.boolean(), default: false },
  "monthEnd.attachCsv": { schema: z.boolean(), default: true },
  /** Language of emails and other messages sent without a page, such as the month-end summary. */
  "language.interface": { schema: z.enum(["de", "en"]), default: "de" },
  "language.defaultInvoiceLanguage": { schema: z.enum(["de", "en"]), default: "de" },
  "invoicing.invoiceDate": { schema: z.enum(["first_of_next_month", "last_of_month"]), default: "first_of_next_month" },
  "invoicing.paymentTermDays": { schema: z.number().int().min(0).max(365), default: 14 },
  /** Decimal string, never a float. */
  "invoicing.vatRatePercent": { schema: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/), default: "19" },
  "invoicing.roundingRule": { schema: z.enum(["none", "up_15", "up_30", "up_60"]), default: "up_15" },
  "invoicing.unitLabelDe": { schema: z.string().min(1).max(40), default: "Stunde" },
  "invoicing.unitLabelEn": { schema: z.string().min(1).max(40), default: "hour" },
  "ai.autoGenerate": { schema: z.boolean(), default: true },
  /** Claude model ID. Empty: the AI_MODEL environment variable set at deploy. */
  "ai.model": { schema: z.string().trim().max(100), default: "" },
  /** Extra guidance for the invoice descriptions, e.g. preferred terms. */
  "ai.styleNotes": { schema: z.string().trim().max(2000), default: "" },
  "timer.forgottenAfterHours": { schema: z.number().int().min(1).max(48), default: 10 },
  /** 1 = Monday, 0 = Sunday. */
  "timer.weekStartsOn": { schema: z.union([z.literal(1), z.literal(0)]), default: 1 },
} as const;

type Definitions = typeof definitions;
export type SettingKey = keyof Definitions;
/** The value type comes from the schema, not from the (literal) default. */
export type SettingValue<K extends SettingKey> = z.output<Definitions[K]["schema"]>;
export type Settings = { [K in SettingKey]: SettingValue<K> };

export const SETTING_KEYS = Object.keys(definitions) as SettingKey[];

export function defaultSettings(): Settings {
  return Object.fromEntries(SETTING_KEYS.map((k) => [k, definitions[k].default])) as Settings;
}

function parseValue<K extends SettingKey>(key: K, raw: unknown): SettingValue<K> | undefined {
  let result = definitions[key].schema.safeParse(raw);
  // The JSON column hands a stored string that looks like a number ("19") back as a number.
  if (!result.success && typeof raw === "number") result = definitions[key].schema.safeParse(String(raw));
  return result.success ? (result.data as SettingValue<K>) : undefined;
}

/** All settings, stored values over defaults. Invalid stored values fall back to the default. */
export async function getSettings(db: DbOrTx): Promise<Settings> {
  const rows = await db.select().from(settings);
  const values = defaultSettings();
  for (const row of rows) {
    if (row.key in definitions) {
      const key = row.key as SettingKey;
      const parsed = parseValue(key, row.value);
      if (parsed !== undefined) (values as Record<SettingKey, unknown>)[key] = parsed;
    }
  }
  return values;
}

export async function getSetting<K extends SettingKey>(db: DbOrTx, key: K): Promise<SettingValue<K>> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  if (!row) return definitions[key].default as SettingValue<K>;
  return parseValue(key, row.value) ?? (definitions[key].default as SettingValue<K>);
}

export async function updateSetting<K extends SettingKey>(
  ctx: ServiceContext,
  key: K,
  value: SettingValue<K>,
): Promise<void> {
  const parsed = parseValue(key, value);
  if (parsed === undefined) {
    throw new ServiceError("VALIDATION", `Invalid value for ${key}`, { field: key });
  }
  await ctx.db.transaction(async (tx) => {
    const [previous] = await tx.select().from(settings).where(eq(settings.key, key));
    await tx
      .insert(settings)
      .values({ key, value: parsed, updatedAt: ctx.now() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: sql`excluded.value`, updatedAt: ctx.now() },
      });
    await writeAudit(tx, ctx.actor, {
      action: "update",
      entity: "setting",
      entityId: key,
      payload: { before: previous?.value ?? definitions[key].default, after: parsed },
    });
  });
}

// --- Forms ------------------------------------------------------------------------------

const BOOLEAN_KEYS: readonly SettingKey[] = ["monthEnd.sendEmail", "monthEnd.includeInvoiceTexts", "monthEnd.attachCsv", "ai.autoGenerate"];
const INTEGER_KEYS: readonly SettingKey[] = ["monthEnd.sendDay", "invoicing.paymentTermDays", "timer.forgottenAfterHours", "timer.weekStartsOn"];

export function isSettingKey(key: string): key is SettingKey {
  return key in definitions;
}

function invalid(key: SettingKey, reason: "required" | "invalid" | "range" | "tooLong" | "decimal"): ServiceError {
  return new ServiceError("VALIDATION", `Invalid value for ${key}`, { field: key, details: { reason } });
}

/**
 * The values of a settings form, as strings, to typed settings. `keys` are
 * the settings the form shows: a checkbox that is not ticked is missing from
 * the form data and means false. Numbers take a decimal comma.
 */
export function parseSettingsForm(keys: readonly string[], form: Record<string, string>): Partial<Settings> {
  const values: Partial<Record<SettingKey, unknown>> = {};
  for (const key of keys) {
    if (!isSettingKey(key)) throw new ServiceError("VALIDATION", `Unknown setting ${key}`);
    const raw = form[key];
    let value: unknown;
    if (BOOLEAN_KEYS.includes(key)) value = raw === "on" || raw === "true";
    else if (INTEGER_KEYS.includes(key)) {
      const text = (raw ?? "").trim();
      if (!text) throw invalid(key, "required");
      if (!/^\d{1,4}$/.test(text)) throw invalid(key, "invalid");
      value = Number(text);
    } else if (key === "invoicing.vatRatePercent") {
      const parsed = parseDecimalInput(raw ?? "");
      if (parsed === null) throw invalid(key, "decimal");
      // "19.00" → "19", "7.50" → "7.5", the way the default is written.
      value = parsed.replace(/\.?0+$/, "");
    } else value = (raw ?? "").trim();

    const result = definitions[key].schema.safeParse(value);
    if (!result.success) {
      const issue = result.error.issues[0];
      const tooLong = issue?.code === "too_big" && typeof value === "string";
      throw invalid(key, tooLong ? "tooLong" : issue?.code === "too_big" || issue?.code === "too_small" ? "range" : value === "" ? "required" : "invalid");
    }
    values[key] = result.data;
  }
  return values as Partial<Settings>;
}

/** Saves several settings in one transaction; each changed one gets its own audit row. */
export async function updateSettings(ctx: ServiceContext, values: Partial<Settings>): Promise<SettingKey[]> {
  const entries = Object.entries(values) as [SettingKey, unknown][];
  for (const [key, value] of entries) {
    if (!isSettingKey(key) || parseValue(key, value) === undefined) throw invalid(key, "invalid");
  }
  return ctx.db.transaction(async (tx) => {
    const current = await getSettings(tx);
    const changed: SettingKey[] = [];
    for (const [key, value] of entries) {
      if (JSON.stringify(current[key]) === JSON.stringify(value)) continue;
      await tx
        .insert(settings)
        .values({ key, value, updatedAt: ctx.now() })
        .onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value`, updatedAt: ctx.now() } });
      await writeAudit(tx, ctx.actor, { action: "update", entity: "setting", entityId: key, payload: { before: current[key], after: value } });
      changed.push(key);
    }
    return changed;
  });
}
