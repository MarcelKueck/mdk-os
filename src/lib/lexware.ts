import "server-only";
import { z } from "zod";
import { ServiceError } from "@/lib/service";

/**
 * Client for the Lexware Office Public API (developers.lexware.io). The key
 * stays in LEXWARE_API_KEY. LEXWARE_API_URL and LEXWARE_APP_URL exist for
 * tests and should stay unset in production.
 *
 * Lexware allows two requests per second per key. Requests from this server
 * start at least 600 ms apart, and a 429 is retried after a growing pause:
 * Lexware sends no Retry-After header, so the client backs off on its own.
 * Reads are retried once after a server or network error. Creating an
 * invoice is retried only after a 429, which Lexware sends before doing
 * anything, so a retry cannot create a second draft.
 */

export const LEXWARE_API_URL = "https://api.lexware.io";
export const LEXWARE_APP_URL = "https://app.lexware.de";

const SPACING_MS = 600;
const TIMEOUT_MS = 20_000;
const RATE_LIMIT_RETRIES = 4;
const READ_RETRIES = 1;
const MAX_PAUSE_MS = 10_000;

export type LexwareErrorReason = "unauthorized" | "not_found" | "rate_limited" | "rejected" | "unavailable" | "invalid_response";

export class LexwareError extends Error {
  readonly reason: LexwareErrorReason;
  /** HTTP status, when Lexware answered. */
  readonly status: number | null;
  constructor(reason: LexwareErrorReason, message: string, options: { status?: number | null; cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.name = "LexwareError";
    this.reason = reason;
    this.status = options.status ?? null;
  }
}

// --- What Lexware sends back (only the fields the app uses) ---------------------------

const addressSchema = z.object({
  supplement: z.string().nullish(),
  street: z.string().nullish(),
  zip: z.string().nullish(),
  city: z.string().nullish(),
  countryCode: z.string().nullish(),
});
export type LexwareAddress = z.infer<typeof addressSchema>;

const contactSchema = z.object({
  id: z.string(),
  roles: z.object({ customer: z.object({ number: z.union([z.number(), z.string()]).nullish() }).nullish() }).nullish(),
  company: z
    .object({
      name: z.string().nullish(),
      vatRegistrationId: z.string().nullish(),
      taxNumber: z.string().nullish(),
    })
    .nullish(),
  person: z
    .object({
      salutation: z.string().nullish(),
      firstName: z.string().nullish(),
      lastName: z.string().nullish(),
    })
    .nullish(),
  addresses: z.object({ billing: z.array(addressSchema).nullish() }).nullish(),
  archived: z.boolean().nullish(),
});
export type LexwareContact = z.infer<typeof contactSchema>;

const contactPageSchema = z.object({ content: z.array(contactSchema) });

const createdSchema = z.object({ id: z.string().min(1) });

const invoiceSchema = z.object({
  id: z.string(),
  /** draft, open, paid, paidoff, voided, … */
  voucherStatus: z.string(),
  /** Set once the invoice is finalised. */
  voucherNumber: z.string().nullish(),
  totalPrice: z
    .object({
      totalNetAmount: z.number().nullish(),
      totalGrossAmount: z.number().nullish(),
      totalTaxAmount: z.number().nullish(),
    })
    .nullish(),
});
export type LexwareInvoice = z.infer<typeof invoiceSchema>;

const paymentsSchema = z.object({
  openAmount: z.number().nullish(),
  /** balanced, openRevenue, openExpense */
  paymentStatus: z.string().nullish(),
  voucherStatus: z.string().nullish(),
  paidDate: z.string().nullish(),
});
export type LexwarePayments = z.infer<typeof paymentsSchema>;

const profileSchema = z.object({
  organizationId: z.string().nullish(),
  companyName: z.string().nullish(),
});
export type LexwareProfile = z.infer<typeof profileSchema>;

// --- What the app sends -------------------------------------------------------------

export type LexwareLineItem = {
  type: "custom";
  name: string;
  description?: string;
  quantity: number;
  unitName: string;
  unitPrice: { currency: "EUR"; netAmount: number; taxRatePercentage: number };
  discountPercentage: number;
};

/** POST /v1/invoices, created as a draft. */
export type LexwareInvoiceDraft = {
  archived: false;
  voucherDate: string;
  address: { contactId: string };
  lineItems: LexwareLineItem[];
  totalPrice: { currency: "EUR" };
  taxConditions: { taxType: "net" };
  paymentConditions: { paymentTermLabel: string; paymentTermDuration: number };
  shippingConditions: { shippingType: "serviceperiod"; shippingDate: string; shippingEndDate: string };
  introduction: string;
  remark: string;
  language: "de" | "en";
};

export interface LexwareClient {
  profile(): Promise<LexwareProfile>;
  /** Customers with this customer number, or whose name contains the text. */
  findContacts(filter: { number: string } | { name: string }): Promise<LexwareContact[]>;
  getContact(id: string): Promise<LexwareContact>;
  /** Creates a draft; Lexware never finalises it on its own. */
  createInvoice(draft: LexwareInvoiceDraft): Promise<{ id: string }>;
  getInvoice(id: string): Promise<LexwareInvoice>;
  getPayments(id: string): Promise<LexwarePayments>;
}

type Env = Record<string, string | undefined>;

/** True when a key is set. The settings page shows this as "connected". */
export function lexwareConfigured(env: Env = process.env): boolean {
  return Boolean(env.LEXWARE_API_KEY?.trim());
}

/** Base URL of the Lexware Office web app, for links that open a voucher. */
export function lexwareAppUrl(env: Env = process.env): string {
  return (env.LEXWARE_APP_URL?.trim() || LEXWARE_APP_URL).replace(/\/+$/, "");
}

/** Spaces the start of requests, across all clients in this server process. */
export type RequestGate = { wait(): Promise<void> };

export function createGate(spacingMs: number, now: () => number, sleep: (ms: number) => Promise<void>): RequestGate {
  let next = 0;
  return {
    async wait() {
      const current = now();
      const start = Math.max(current, next);
      next = start + spacingMs;
      if (start > current) await sleep(start - current);
    },
  };
}

const sleepFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const sharedGate = createGate(SPACING_MS, () => Date.now(), sleepFor);

export type LexwareClientOptions = {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  gate?: RequestGate;
};

/** A client for the key in the environment, or null when none is set. */
export function createLexwareClient(env: Env = process.env, options: LexwareClientOptions = {}): LexwareClient | null {
  const apiKey = env.LEXWARE_API_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = (env.LEXWARE_API_URL?.trim() || LEXWARE_API_URL).replace(/\/+$/, "");
  const fetchImpl = options.fetch ?? fetch;
  const sleep = options.sleep ?? sleepFor;
  const gate = options.gate ?? sharedGate;

  async function request<T>(method: "GET" | "POST", path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    const label = `${method} ${path.split("?")[0]}`;
    let rateLimited = 0;
    let readFailures = 0;
    for (;;) {
      await gate.wait();
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
          cache: "no-store",
        });
      } catch (error) {
        if (method === "GET" && readFailures < READ_RETRIES) {
          readFailures += 1;
          await sleep(1000);
          continue;
        }
        const message = error instanceof Error ? error.message : String(error);
        throw new LexwareError("unavailable", `Lexware did not answer ${label}: ${message}`, { cause: error });
      }

      if (response.status === 429 && rateLimited < RATE_LIMIT_RETRIES) {
        await sleep(pauseAfter(response, rateLimited));
        rateLimited += 1;
        continue;
      }
      if (response.status >= 500 && method === "GET" && readFailures < READ_RETRIES) {
        readFailures += 1;
        await sleep(1000);
        continue;
      }
      if (!response.ok) throw await errorFrom(response, label);

      const json: unknown = await response.json().catch(() => undefined);
      const parsed = schema.safeParse(json);
      if (!parsed.success) {
        throw new LexwareError("invalid_response", `Unexpected answer from Lexware to ${label}`, { status: response.status });
      }
      return parsed.data;
    }
  }

  const id = (value: string) => encodeURIComponent(value);

  return {
    profile: () => request("GET", "/v1/profile", profileSchema),
    async findContacts(filter) {
      const params = new URLSearchParams({ customer: "true" });
      if ("number" in filter) params.set("number", filter.number);
      else params.set("name", filter.name);
      const page = await request("GET", `/v1/contacts?${params.toString()}`, contactPageSchema);
      return page.content;
    },
    getContact: (contactId) => request("GET", `/v1/contacts/${id(contactId)}`, contactSchema),
    createInvoice: (draft) => request("POST", "/v1/invoices", createdSchema, draft),
    getInvoice: (invoiceId) => request("GET", `/v1/invoices/${id(invoiceId)}`, invoiceSchema),
    getPayments: (voucherId) => request("GET", `/v1/payments/${id(voucherId)}`, paymentsSchema),
  };
}

/** Pause before retrying a 429: Retry-After if Lexware ever sends one, else 1, 2, 4, 8 seconds. */
function pauseAfter(response: Response, attempt: number): number {
  const header = Number(response.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, MAX_PAUSE_MS);
  return Math.min(1000 * 2 ** attempt, MAX_PAUSE_MS);
}

async function errorFrom(response: Response, label: string): Promise<LexwareError> {
  const detail = describeErrorBody(await response.text().catch(() => ""));
  const status = response.status;
  const reason: LexwareErrorReason =
    status === 401 || status === 403
      ? "unauthorized"
      : status === 404
        ? "not_found"
        : status === 429
          ? "rate_limited"
          : status >= 500
            ? "unavailable"
            : "rejected";
  return new LexwareError(reason, `Lexware answered ${status} to ${label}${detail ? `: ${detail}` : ""}`, { status });
}

/**
 * The readable part of an error body. Newer endpoints send `message` and
 * `details` with a field each; older ones an `IssueList`.
 */
export function describeErrorBody(text: string): string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return text.trim().slice(0, 300);
  }
  const parts: string[] = [];
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    if (typeof record.message === "string") parts.push(record.message);
    for (const detail of Array.isArray(record.details) ? record.details : []) {
      const d = (detail ?? {}) as Record<string, unknown>;
      const text = [d.field, d.message ?? d.violation].filter((v) => typeof v === "string" && v).join(": ");
      if (text) parts.push(text);
    }
    for (const issue of Array.isArray(record.IssueList) ? record.IssueList : []) {
      const i = (issue ?? {}) as Record<string, unknown>;
      const text = [i.source, i.i18nKey ?? i.type].filter((v) => typeof v === "string" && v).join(": ");
      if (text) parts.push(text);
    }
  }
  return parts.join("; ").slice(0, 500);
}

/** The client, or the error that tells the UI the key is missing. */
export function requireLexware(lexware: LexwareClient | null): LexwareClient {
  if (!lexware) throw new ServiceError("LEXWARE_NOT_CONFIGURED", "LEXWARE_API_KEY is not set");
  return lexware;
}

/** A Lexware error as a service error the UI can show, with Lexware's explanation. Anything else passes through. */
export function lexwareFailure(error: unknown): unknown {
  if (error instanceof LexwareError) {
    return new ServiceError("LEXWARE_FAILED", error.message, { details: { reason: error.reason, message: error.message } });
  }
  return error;
}

/** The amount Lexware sends as a JSON number, as a decimal with two places: 1999.2 → "1999.20". */
export function lexwareAmount(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return value.toFixed(2);
}
