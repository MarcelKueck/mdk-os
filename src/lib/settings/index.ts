import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { ServiceError, type ServiceContext } from "@/lib/service";
import { settings } from "./schema";

/**
 * Typed settings with the defaults from the plan. A key without a row in the
 * settings table uses its default. Phase 0 and 1 read the ones they need; the
 * settings page that edits all of them arrives in phase 3.
 */
const definitions = {
  "monthEnd.sendEmail": { schema: z.boolean(), default: true },
  "monthEnd.recipient": { schema: z.email(), default: "marcel@marcelkueck.dev" },
  "monthEnd.includeInvoiceTexts": { schema: z.boolean(), default: false },
  "monthEnd.attachCsv": { schema: z.boolean(), default: true },
  "language.defaultInvoiceLanguage": { schema: z.enum(["de", "en"]), default: "de" },
  "invoicing.paymentTermDays": { schema: z.number().int().min(0).max(365), default: 14 },
  /** Decimal string, never a float. */
  "invoicing.vatRatePercent": { schema: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/), default: "19" },
  "invoicing.roundingRule": { schema: z.enum(["none", "up_15", "up_30", "up_60"]), default: "up_15" },
  "invoicing.unitLabelDe": { schema: z.string().min(1).max(40), default: "Stunde" },
  "invoicing.unitLabelEn": { schema: z.string().min(1).max(40), default: "hour" },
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
  const result = definitions[key].schema.safeParse(raw);
  return result.success ? (result.data as SettingValue<K>) : undefined;
}

/** All settings, stored values over defaults. Invalid stored values fall back to the default. */
export async function getSettings(db: Db): Promise<Settings> {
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

export async function getSetting<K extends SettingKey>(db: Db, key: K): Promise<SettingValue<K>> {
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
