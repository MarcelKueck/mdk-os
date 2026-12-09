import { describe, expect, it } from "vitest";
import {
  createGate,
  createLexwareClient,
  describeErrorBody,
  LexwareError,
  lexwareAmount,
  lexwareAppUrl,
  lexwareConfigured,
  type LexwareInvoiceDraft,
} from "./lexware";

const ENV = { LEXWARE_API_KEY: "secret-key", LEXWARE_API_URL: "https://lexware.test/" };

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A fetch that answers from a list and records the requests. */
function fakeFetch(answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const answer = answers.shift();
    if (!answer) throw new Error("No answer left");
    if (answer instanceof Error) throw answer;
    return answer;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function client(answers: (Response | Error)[]) {
  const fetch = fakeFetch(answers);
  const pauses: number[] = [];
  const lexware = createLexwareClient(ENV, {
    fetch: fetch.impl,
    sleep: async (ms) => {
      pauses.push(ms);
    },
    gate: { wait: async () => {} },
  })!;
  return { lexware, calls: fetch.calls, pauses };
}

const DRAFT: LexwareInvoiceDraft = {
  archived: false,
  voucherDate: "2026-09-01T00:00:00.000+02:00",
  address: { contactId: "c-1" },
  lineItems: [],
  totalPrice: { currency: "EUR" },
  taxConditions: { taxType: "net" },
  paymentConditions: { paymentTermLabel: "14 Tage", paymentTermDuration: 14 },
  shippingConditions: { shippingType: "serviceperiod", shippingDate: "2026-08-01T00:00:00.000+02:00", shippingEndDate: "2026-08-31T00:00:00.000+02:00" },
  introduction: "",
  remark: "",
  language: "de",
};

describe("lexware client", () => {
  it("exists only with a key, and links to the web app", () => {
    expect(createLexwareClient({})).toBeNull();
    expect(createLexwareClient({ LEXWARE_API_KEY: "  " })).toBeNull();
    expect(lexwareConfigured({})).toBe(false);
    expect(lexwareConfigured(ENV)).toBe(true);
    expect(lexwareAppUrl({})).toBe("https://app.lexware.de");
    expect(lexwareAppUrl({ LEXWARE_APP_URL: "http://localhost:3299/" })).toBe("http://localhost:3299");
  });

  it("sends the key as a bearer token and finds customers by number or name", async () => {
    const contact = {
      id: "c-1",
      roles: { customer: { number: 10002 } },
      company: { name: "4motionsports GmbH", vatRegistrationId: "DE123456789" },
      addresses: { billing: [{ street: "Hauptstr. 5", zip: "80331", city: "München", countryCode: "DE" }] },
    };
    const { lexware, calls } = client([json(200, { content: [contact], totalElements: 1 }), json(200, { content: [] })]);
    const found = await lexware.findContacts({ number: "10002" });
    expect(found[0]).toMatchObject({ id: "c-1", company: { name: "4motionsports GmbH" } });
    expect(await lexware.findContacts({ name: "Müller & Co" })).toEqual([]);
    expect(calls[0]).toMatchObject({ method: "GET", url: "https://lexware.test/v1/contacts?customer=true&number=10002" });
    expect(calls[0]!.headers).toMatchObject({ Authorization: "Bearer secret-key", Accept: "application/json" });
    expect(calls[1]!.url).toBe("https://lexware.test/v1/contacts?customer=true&name=M%C3%BCller+%26+Co");
  });

  it("creates an invoice as a draft with a JSON body", async () => {
    const { lexware, calls } = client([json(201, { id: "inv-1", resourceUri: "https://lexware.test/v1/invoices/inv-1", version: 1 })]);
    expect(await lexware.createInvoice(DRAFT)).toEqual({ id: "inv-1" });
    expect(calls[0]).toMatchObject({ method: "POST", url: "https://lexware.test/v1/invoices", body: DRAFT });
    expect(calls[0]!.headers["Content-Type"]).toBe("application/json");
  });

  it("waits and retries when throttled, also for a new invoice", async () => {
    const { lexware, calls, pauses } = client([new Response("", { status: 429 }), new Response("", { status: 429 }), json(201, { id: "inv-1" })]);
    expect(await lexware.createInvoice(DRAFT)).toEqual({ id: "inv-1" });
    expect(calls).toHaveLength(3);
    expect(pauses).toEqual([1000, 2000]);

    const limited = client(Array.from({ length: 5 }, () => new Response("", { status: 429 })));
    await expect(limited.lexware.getInvoice("inv-1")).rejects.toMatchObject({ reason: "rate_limited", status: 429 });
    expect(limited.calls).toHaveLength(5);
    expect(limited.pauses).toEqual([1000, 2000, 4000, 8000]);
  });

  it("retries a read once after a server or network error, never a new invoice", async () => {
    const read = client([new Response("", { status: 503 }), json(200, { id: "inv-1", voucherStatus: "draft" })]);
    expect(await read.lexware.getInvoice("inv-1")).toMatchObject({ voucherStatus: "draft" });
    expect(read.calls).toHaveLength(2);

    const network = client([new TypeError("fetch failed"), json(200, { openAmount: 0, paymentStatus: "balanced" })]);
    expect(await network.lexware.getPayments("inv-1")).toMatchObject({ openAmount: 0 });

    const create = client([new Response("", { status: 502 })]);
    await expect(create.lexware.createInvoice(DRAFT)).rejects.toMatchObject({ reason: "unavailable", status: 502 });
    expect(create.calls).toHaveLength(1);

    const lost = client([new TypeError("fetch failed")]);
    await expect(lost.lexware.createInvoice(DRAFT)).rejects.toMatchObject({ reason: "unavailable", status: null });
    expect(lost.calls).toHaveLength(1);
  });

  it("explains refusals without the key", async () => {
    const body = {
      status: 400,
      message: "Validation failed for request.",
      details: [{ violation: "NOTNULL", field: "lineItems[0].unitPrice.taxRatePercentage", message: "darf nicht leer sein" }],
    };
    const { lexware } = client([json(400, body), new Response("", { status: 401 }), new Response("", { status: 404 })]);
    const error = await lexware.createInvoice(DRAFT).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LexwareError);
    expect(error).toMatchObject({ reason: "rejected", status: 400 });
    expect((error as Error).message).toBe(
      "Lexware answered 400 to POST /v1/invoices: Validation failed for request.; lineItems[0].unitPrice.taxRatePercentage: darf nicht leer sein",
    );
    expect((error as Error).message).not.toContain("secret-key");
    await expect(lexware.profile()).rejects.toMatchObject({ reason: "unauthorized" });
    await expect(lexware.getContact("missing")).rejects.toMatchObject({ reason: "not_found" });
    expect(describeErrorBody(JSON.stringify({ IssueList: [{ i18nKey: "missing_entity", source: "company and person" }] }))).toBe(
      "company and person: missing_entity",
    );
    expect(describeErrorBody("Gateway Timeout")).toBe("Gateway Timeout");
  });

  it("refuses an answer it does not understand", async () => {
    const { lexware } = client([json(200, { unexpected: true })]);
    await expect(lexware.getInvoice("inv-1")).rejects.toMatchObject({ reason: "invalid_response" });
  });

  it("starts requests at least the spacing apart", async () => {
    let clock = 10_000;
    const slept: number[] = [];
    const gate = createGate(600, () => clock, async (ms) => {
      slept.push(ms);
    });
    await Promise.all([gate.wait(), gate.wait(), gate.wait()]);
    expect(slept).toEqual([600, 1200]);
    clock += 5000;
    await gate.wait();
    expect(slept).toEqual([600, 1200]);
  });

  it("turns Lexware amounts into decimals", () => {
    expect(lexwareAmount(1999.2)).toBe("1999.20");
    expect(lexwareAmount(0)).toBe("0.00");
    expect(lexwareAmount(null)).toBeNull();
    expect(lexwareAmount(undefined)).toBeNull();
  });
});
