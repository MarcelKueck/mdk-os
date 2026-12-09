import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { e2eDatabaseUrl } from "../tests/env";
import { openApp } from "./account";

const KEYS = ["invoicing.paymentTermDays", "invoicing.vatRatePercent"];

/** The other smoke tests expect the defaults. */
test.afterEach(async () => {
  const sql = postgres(e2eDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await sql`delete from settings where key in ${sql(KEYS)}`;
  } finally {
    await sql.end();
  }
});

test("settings: a wrong value is refused, a right one is saved, logged and kept after a reload", async ({ page }) => {
  await openApp(page, "/de/einstellungen");

  const terms = page.getByLabel("Zahlungsziel in Tagen");
  const vat = page.getByLabel("USt-Satz im Inland (%)");
  const form = page.locator("form").filter({ has: terms });
  await expect(terms).toHaveValue("14");
  await expect(vat).toHaveValue("19");

  await terms.fill("400");
  await form.getByRole("button", { name: "Speichern" }).click();
  await expect(form.getByText("Der Wert liegt außerhalb des erlaubten Bereichs.")).toBeVisible();

  await terms.fill("30");
  await vat.fill("7");
  await form.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Einstellungen gespeichert.")).toBeVisible();

  await page.reload();
  await expect(terms).toHaveValue("30");
  await expect(vat).toHaveValue("7");

  const sql = postgres(e2eDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    const rows = await sql<{ entity_id: string }[]>`
      select entity_id from audit_log where entity = 'setting' and action = 'update' order by entity_id`;
    expect(rows.map((r) => r.entity_id)).toEqual(KEYS);
  } finally {
    await sql.end();
  }
});
