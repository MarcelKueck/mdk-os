import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { e2eDatabaseUrl } from "../tests/env";
import { openApp } from "./account";

/** The month before the current one in Berlin, which is the month that gets invoiced. */
function previousPeriod(): string {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit" })
    .format(new Date())
    .split("-")
    .map(Number) as [number, number];
  const index = year * 12 + (month - 1) - 1;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const CLIENT = "E2E Kunde GmbH";

/** A client at 80 € an hour with 21 tracked hours in the month: RE0005's figures. */
async function seedMonth(period: string): Promise<void> {
  const sql = postgres(e2eDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    const [client] = await sql<{ id: string }[]>`
      insert into clients (name, customer_number, default_hourly_rate) values (${CLIENT}, '10099', 80) returning id`;
    const [project] = await sql<{ id: string }[]>`
      insert into projects (client_id, name, scope_note_de, scope_note_en)
      values (${client!.id}, 'E2E Plattform', 'Weiterentwicklung der Plattform', 'Further development of the platform')
      returning id`;
    for (const day of ["03", "10", "17"]) {
      await sql`insert into time_entries (project_id, description, duration_minutes, local_date)
        values (${project!.id}, 'Entwicklung', 420, ${`${period}-${day}`})`;
    }
  } finally {
    await sql.end();
  }
}

/** The other smoke tests expect an empty app: the seeded client goes again. */
test.afterEach(async () => {
  const sql = postgres(e2eDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    const clients = sql`select id from clients where name = ${CLIENT}`;
    await sql`delete from time_entries where project_id in (select id from projects where client_id in (${clients}))`;
    await sql`delete from invoice_kits where client_id in (${clients})`;
    await sql`delete from month_reports`;
    await sql`delete from projects where client_id in (${clients})`;
    await sql`delete from clients where name = ${CLIENT}`;
  } finally {
    await sql.end();
  }
});

test("month-end: hours summary, invoice kit with copy buttons, mark as invoiced", async ({ page, context }) => {
  const period = previousPeriod();
  await seedMonth(period);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page, `/de/monat/${period}`);

  await expect(page.getByRole("heading", { level: 1 })).toContainText(period.slice(0, 4));
  await expect(page.getByText("21,00").first()).toBeVisible();
  await expect(page.getByText("1.680,00 €").first()).toBeVisible();
  await expect(page.getByText("Alles in Ordnung: keine offenen Punkte.")).toBeVisible();

  await page.getByRole("button", { name: "1 Rechnung erstellen" }).click();
  const kit = page.getByRole("article").filter({ hasText: "E2E Kunde GmbH" });
  await expect(kit).toBeVisible();
  await expect(kit.getByText("Bereit", { exact: true })).toBeVisible();
  // No AI in the smoke test: the project's scope note stands in for the description.
  await expect(kit.getByText("Weiterentwicklung der Plattform")).toBeVisible();

  // Numbers copy in the format Lexware expects, and the copied value gets a check mark.
  await kit.getByRole("button", { name: "Menge 21 kopieren" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("21");
  await expect(kit.getByText(/^1 von \d+ Werten kopiert$/)).toBeVisible();
  await kit.getByRole("button", { name: "Einzelpreis 80,00 kopieren" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("80,00");

  // The control box shows the totals Lexware must show.
  await expect(kit.getByText("1.999,20 €")).toBeVisible();
  await expect(kit.getByText("319,20 €")).toBeVisible();

  // Edit a brick in place; it is then marked as edited.
  await kit.getByRole("button", { name: "Einleitungstext bearbeiten" }).click();
  await kit.getByRole("textbox", { name: "Einleitungstext" }).fill("Vielen Dank für den Auftrag.");
  await kit.getByRole("button", { name: "Speichern" }).click();
  await expect(kit.getByText("Vielen Dank für den Auftrag.")).toBeVisible();
  await expect(kit.getByText("Bearbeitet", { exact: true })).toBeVisible();

  // The language switch shows the English kit.
  await kit.getByRole("button", { name: "en", exact: true }).click();
  await expect(kit.getByText(/^Thank you for the continued collaboration/)).toBeVisible();
  await kit.getByRole("button", { name: "de", exact: true }).click();
  await expect(kit.getByText("Vielen Dank für den Auftrag.")).toBeVisible();

  // Step 4: the invoice number from Lexware marks the kit as invoiced.
  await kit.getByLabel("Rechnungsnummer aus Lexware").fill("RE9001");
  await kit.getByRole("button", { name: "Als abgerechnet markieren" }).click();
  await expect(kit.getByText(/^Abgerechnet als RE9001 am/)).toBeVisible();
  await expect(kit.getByText(/^Rechnung RE9001 für/)).toBeVisible();
  await expect(page.getByText("Das hat nicht geklappt")).toHaveCount(0);
});
