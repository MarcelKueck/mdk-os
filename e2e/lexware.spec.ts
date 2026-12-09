import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { e2eDatabaseUrl } from "../tests/env";
import { openApp } from "./account";
import { LEXWARE_MOCK_PORT, startLexwareMock, type LexwareMock } from "./lexware-mock";

/** The month before the current one in Berlin, which is the month that gets invoiced. */
function previousPeriod(): string {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit" })
    .format(new Date())
    .split("-")
    .map(Number) as [number, number];
  const index = year * 12 + (month - 1) - 1;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const CLIENT = "E2E Lexware";
const CONTACT = {
  id: "e2e-contact",
  roles: { customer: { number: 10042 } },
  company: { name: "E2E Lexware GmbH", vatRegistrationId: "DE999999999" },
  addresses: { billing: [{ street: "Musterstraße 1", zip: "80331", city: "München", countryCode: "DE" }] },
};

let lexware: LexwareMock;

test.beforeAll(async () => {
  lexware = await startLexwareMock([CONTACT]);
});

test.afterAll(async () => {
  await lexware.close();
});

/** A domestic client at 80 € an hour with 21 tracked hours in the month, not yet linked to Lexware. */
async function seed(period: string): Promise<string> {
  const sql = postgres(e2eDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    const [client] = await sql<{ id: string }[]>`
      insert into clients (name, customer_number, default_hourly_rate) values (${CLIENT}, '10042', 80) returning id`;
    const [project] = await sql<{ id: string }[]>`
      insert into projects (client_id, name, scope_note_de, scope_note_en)
      values (${client!.id}, 'E2E Shop', 'Weiterentwicklung des Shops', 'Further development of the shop')
      returning id`;
    for (const day of ["03", "10", "17"]) {
      await sql`insert into time_entries (project_id, description, duration_minutes, local_date)
        values (${project!.id}, 'Entwicklung', 420, ${`${period}-${day}`})`;
    }
    return client!.id;
  } finally {
    await sql.end();
  }
}

test.afterEach(async () => {
  const sql = postgres(e2eDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    const clients = sql`select id from clients where customer_number = '10042'`;
    await sql`delete from time_entries where project_id in (select id from projects where client_id in (${clients}))`;
    await sql`delete from invoice_kits where client_id in (${clients})`;
    await sql`delete from month_reports`;
    await sql`delete from projects where client_id in (${clients})`;
    await sql`delete from clients where customer_number = '10042'`;
  } finally {
    await sql.end();
  }
});

test("Lexware: import the client, create the draft, take over the invoice number", async ({ page }) => {
  const period = previousPeriod();
  const clientId = await seed(period);
  await openApp(page, `/de/kunden/${clientId}`);

  // Import from Lexware: the search starts with the customer number.
  await page.getByRole("button", { name: "Aus Lexware übernehmen" }).click();
  const dialog = page.getByRole("dialog", { name: "Aus Lexware übernehmen" });
  const result = dialog.getByRole("list", { name: "Kunden in Lexware" }).getByRole("listitem");
  await expect(result).toHaveCount(1);
  await expect(result).toContainText("E2E Lexware GmbH");
  await expect(result).toContainText("Musterstraße 1");
  await result.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByText("Daten von E2E Lexware GmbH aus Lexware übernommen.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E Lexware GmbH");
  await expect(page.getByText(/^Musterstraße 1\s+80331 München$/)).toBeVisible();
  await expect(page.getByText("DE999999999")).toBeVisible();
  await expect(page.getByText("Verknüpft", { exact: true })).toBeVisible();

  // The kit goes to Lexware as a draft.
  await page.goto(`/de/monat/${period}`);
  await page.getByRole("button", { name: "1 Rechnung erstellen" }).click();
  const kit = page.getByRole("article").filter({ hasText: "E2E Lexware GmbH" });
  await expect(kit.getByText("Bereit", { exact: true })).toBeVisible();
  const panel = kit.getByRole("region", { name: "Lexware Office" });
  await panel.getByRole("button", { name: "Entwurf in Lexware anlegen" }).click();
  await expect(page.getByText("Entwurf in Lexware angelegt.")).toBeVisible();
  await expect(panel.getByRole("link", { name: "In Lexware öffnen" })).toHaveAttribute(
    "href",
    `http://localhost:${LEXWARE_MOCK_PORT}/app/permalink/invoices/edit/e2e-invoice-1`,
  );
  await expect(panel.getByText("Entwurf", { exact: true })).toBeVisible();

  expect(lexware.posted).toHaveLength(1);
  expect(lexware.posted[0]).toMatchObject({
    address: { contactId: "e2e-contact" },
    language: "de",
    taxConditions: { taxType: "net" },
    shippingConditions: { shippingType: "serviceperiod", shippingDate: expect.stringMatching(new RegExp(`^${period}-01T00:00:00.000\\+0[12]:00$`)) },
    lineItems: [
      {
        type: "custom",
        name: "E2E Shop",
        description: "Weiterentwicklung des Shops",
        quantity: 21,
        unitName: "Stunde",
        unitPrice: { currency: "EUR", netAmount: 80, taxRatePercentage: 19 },
      },
    ],
  });

  // Marcel finalises it in Lexware; the status check takes the number over and invoices the kit.
  lexware.invoices.set("e2e-invoice-1", { ...lexware.invoices.get("e2e-invoice-1"), voucherStatus: "open", voucherNumber: "RE0042" });
  await panel.getByRole("button", { name: "Status abrufen" }).click();
  await expect(page.getByText("Rechnung RE0042 aus Lexware übernommen.")).toBeVisible();
  await expect(kit.getByText(/^Abgerechnet als RE0042 am/)).toBeVisible();
  await expect(panel.getByText("Offen", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "In Lexware öffnen" })).toHaveAttribute("href", /\/permalink\/invoices\/view\/e2e-invoice-1$/);
  await expect(page.getByText("Das hat nicht geklappt")).toHaveCount(0);
});
