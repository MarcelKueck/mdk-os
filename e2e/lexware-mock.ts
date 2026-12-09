import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

/**
 * A stand-in for the Lexware Office API, for the smoke test only: the app
 * under test gets LEXWARE_API_URL pointing here (see playwright.config.ts).
 * It answers the handful of endpoints the app uses and keeps what was sent.
 */

export const LEXWARE_MOCK_PORT = Number(process.env.E2E_LEXWARE_PORT ?? 3299);
export const LEXWARE_MOCK_KEY = "e2e-lexware-key";

type Json = Record<string, unknown>;

export type LexwareMock = {
  contacts: Json[];
  invoices: Map<string, Json>;
  posted: Json[];
  close: () => Promise<void>;
};

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Json> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Json;
}

export async function startLexwareMock(contacts: Json[]): Promise<LexwareMock> {
  const mock: Omit<LexwareMock, "close"> = { contacts, invoices: new Map(), posted: [] };

  const server = createServer((req, res) => {
    void (async () => {
      if (req.headers.authorization !== `Bearer ${LEXWARE_MOCK_KEY}`) return send(res, 401, { message: "Unauthorized" });
      const url = new URL(req.url ?? "/", `http://localhost:${LEXWARE_MOCK_PORT}`);
      const [, version, resource, id] = url.pathname.split("/");
      if (version !== "v1") return send(res, 404, { message: "Not found" });

      if (req.method === "GET" && resource === "profile") return send(res, 200, { organizationId: "e2e-org", companyName: "E2E Firma" });
      if (req.method === "GET" && resource === "contacts" && !id) {
        const number = url.searchParams.get("number");
        const name = url.searchParams.get("name")?.toLowerCase();
        const content = mock.contacts.filter((c) => {
          const roles = c.roles as { customer?: { number?: number } } | undefined;
          const company = c.company as { name?: string } | undefined;
          return number ? String(roles?.customer?.number) === number : Boolean(name && company?.name?.toLowerCase().includes(name));
        });
        return send(res, 200, { content, totalElements: content.length, first: true, last: true });
      }
      if (req.method === "GET" && resource === "contacts" && id) {
        const contact = mock.contacts.find((c) => c.id === id);
        return contact ? send(res, 200, contact) : send(res, 404, { message: "Contact not found" });
      }
      if (req.method === "POST" && resource === "invoices" && !id) {
        const body = await readJson(req);
        mock.posted.push(body);
        const invoiceId = `e2e-invoice-${mock.posted.length}`;
        mock.invoices.set(invoiceId, {
          id: invoiceId,
          voucherStatus: "draft",
          totalPrice: { currency: "EUR", totalNetAmount: 1680, totalGrossAmount: 1999.2, totalTaxAmount: 319.2 },
        });
        return send(res, 201, { id: invoiceId, resourceUri: `http://localhost:${LEXWARE_MOCK_PORT}/v1/invoices/${invoiceId}`, version: 1 });
      }
      if (req.method === "GET" && resource === "invoices" && id) {
        const invoice = mock.invoices.get(id);
        return invoice ? send(res, 200, invoice) : send(res, 404, { message: "Invoice not found" });
      }
      if (req.method === "GET" && resource === "payments" && id) {
        const invoice = mock.invoices.get(id);
        if (!invoice) return send(res, 404, { message: "Voucher not found" });
        const paid = invoice.voucherStatus === "paid";
        return send(res, 200, {
          openAmount: paid ? 0 : 1999.2,
          currency: "EUR",
          paymentStatus: paid ? "balanced" : "openRevenue",
          voucherType: "invoice",
          voucherStatus: invoice.voucherStatus,
          paidDate: paid ? "2026-12-08T00:00:00.000+01:00" : null,
        });
      }
      return send(res, 404, { message: "Not found" });
    })().catch(() => send(res, 500, { message: "Mock failed" }));
  });

  await new Promise<void>((resolve) => server.listen(LEXWARE_MOCK_PORT, resolve));
  return {
    ...mock,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
