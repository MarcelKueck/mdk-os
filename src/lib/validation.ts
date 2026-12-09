import { z } from "zod";
import { FIELD_ERRORS, type FieldError } from "@/lib/action-result";
import { parseDecimalInput, toHundredths } from "@/lib/decimal";
import { isPlainDate } from "@/lib/time-zone";

/**
 * Field schemas shared by the services. They accept what forms send (strings,
 * empty strings for blank fields, "on" for checked boxes) as well as typed
 * values from code, so the same rules apply to forms, scripts and tests.
 * Optional fields may be left out; blank or missing becomes null.
 *
 * Custom issues use a message from FIELD_ERRORS; the UI translates it.
 */
export { FIELD_ERRORS, type FieldError };

export const blankToNull = (value: unknown) =>
  value === undefined || (typeof value === "string" && value.trim() === "") ? null : value;
export const blankToUndefined = (value: unknown) =>
  value === null || (typeof value === "string" && value.trim() === "") ? undefined : value;

/** Optional in the input; a missing value becomes null. */
const orNull = <T extends z.ZodType>(schema: T) =>
  schema.optional().transform((value): z.output<T> | null => (value === undefined ? null : value));

/** Optional in the input and output; blank strings count as missing. */
export const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(blankToUndefined, schema.optional()).optional();

export const requiredText = (max: number) => z.string().trim().min(1).max(max);

export const optionalText = (max: number) =>
  orNull(z.preprocess((v) => blankToNull(typeof v === "string" ? v.trim() : v), z.string().max(max).nullable()));

/** A checkbox: "on", "true", "1" or true. Missing means unchecked. */
export const checkbox = z
  .preprocess((v) => v === true || v === "on" || v === "true" || v === "1", z.boolean())
  .optional()
  .transform((v) => v ?? false);

/** A decimal with at most two places, "80,00" or "80.00"; blank means null. */
export const optionalDecimal = ({ max, positive = false }: { max: string; positive?: boolean }) =>
  orNull(
    z.preprocess(
      blankToNull,
      z
        .union([z.string(), z.number()])
        .nullable()
        .transform((value, ctx) => {
          if (value === null) return null;
          const parsed = parseDecimalInput(String(value));
          const hundredths = parsed === null ? null : toHundredths(parsed);
          if (hundredths === null || hundredths > toHundredths(max) || (positive && hundredths <= 0n)) {
            ctx.addIssue({ code: "custom", message: "decimal" satisfies FieldError });
            return z.NEVER;
          }
          return parsed;
        }),
    ),
  );

export const optionalInteger = (min: number, max: number) =>
  orNull(
    z.preprocess(
      (v) => {
        const blank = blankToNull(v);
        return typeof blank === "string" ? Number(blank) : blank;
      },
      z.number().int().min(min).max(max).nullable(),
    ),
  );

export const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((v) => v.toLowerCase());

export const optionalHexColor = orNull(z.preprocess(blankToNull, hexColor.nullable()));

export const optionalUuid = orNull(z.preprocess(blankToNull, z.uuid().nullable()));

/** Enum that treats a blank select as null. */
export const optionalEnum = <const T extends readonly [string, ...string[]]>(values: T) =>
  orNull(z.preprocess(blankToNull, z.enum(values).nullable()));

export const plainDate = z.string().refine(isPlainDate, { message: "date" satisfies FieldError });

export const optionalEmail = orNull(z.preprocess(blankToNull, z.email().max(320).nullable()));
