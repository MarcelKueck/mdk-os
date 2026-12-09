/** Values of the CRM enums. Client-safe, so forms can list them. */

export const TAX_CASES = ["domestic", "eu_reverse_charge", "third_country"] as const;
export type TaxCase = (typeof TAX_CASES)[number];

/** How billed hours are rounded, once per project and month. */
export const ROUNDING_RULES = ["none", "up_15", "up_30", "up_60"] as const;
export type RoundingRule = (typeof ROUNDING_RULES)[number];

export const PROJECT_STATUSES = ["active", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const SALUTATIONS = ["mr", "ms", "none"] as const;
export type Salutation = (typeof SALUTATIONS)[number];
