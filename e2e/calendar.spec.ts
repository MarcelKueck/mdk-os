import { expect, test } from "@playwright/test";
import { openApp } from "./account";

// An American browser, whose own date picker starts the week on Sunday.
test.use({ locale: "en-US" });

test("type a date or pick it from a calendar that starts on Monday", async ({ page }) => {
  await openApp(page);

  // Manual entry: typed dates are read when the field is left.
  await page.getByRole("button", { name: "Zeit nachtragen" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Zeit nachtragen" });
  const date = dialog.getByRole("textbox", { name: "Datum" });
  await date.fill("3.2.26");
  await date.press("Tab");
  await expect(date).toHaveValue("03.02.2026");

  // The calendar opens on that day, weeks from Monday to Sunday.
  await dialog.getByRole("button", { name: "Kalender öffnen" }).click();
  const calendar = page.getByRole("dialog", { name: "Datum wählen" });
  await expect(calendar.getByRole("heading")).toHaveText("Februar 2026");
  await expect(calendar.getByRole("columnheader").first()).toHaveText("Mo");
  await expect(calendar.getByRole("columnheader").last()).toHaveText("So");
  await expect(calendar.getByRole("button", { name: "Dienstag, 3. Februar 2026" })).toBeFocused();

  // Keyboard: Home goes to the Monday, Enter picks it and returns to the field.
  await page.keyboard.press("Home");
  await expect(calendar.getByRole("button", { name: "Montag, 2. Februar 2026" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(calendar).toBeHidden();
  await expect(date).toHaveValue("02.02.2026");
  await expect(date).toBeFocused();

  // Escape closes the calendar, not the dialog around it.
  await date.press("Alt+ArrowDown");
  await expect(calendar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(calendar).toBeHidden();
  await expect(dialog).toBeVisible();

  await dialog.getByRole("textbox", { name: "Beschreibung" }).fill("Kalender-Test");
  await dialog.getByRole("textbox", { name: "Dauer" }).fill("0:30");
  await dialog.getByRole("button", { name: "Eintragen" }).click();
  await expect(dialog).toBeHidden();

  // The list on that day: its calendar button moves the entry to another day.
  await page.goto("/de/zeiten?from=2026-02-02&to=2026-02-02");
  const list = page.getByRole("main");
  const description = list.getByRole("textbox", { name: "Beschreibung" });
  await expect(description).toHaveValue("Kalender-Test");
  await list.getByRole("button", { name: "Datum ändern" }).click();
  await expect(calendar.getByRole("columnheader").first()).toHaveText("Mo");
  await calendar.getByRole("button", { name: "Mittwoch, 4. Februar 2026" }).click();
  await expect(calendar).toBeHidden();
  await expect(description).toHaveCount(0);

  // The filter fields take typed dates too; the entry is on the 4th now.
  // Exact names: the calendar button must not leak into the field's label.
  const from = page.getByRole("textbox", { name: "Von", exact: true });
  const to = page.getByRole("textbox", { name: "Bis", exact: true });
  await expect(from).toHaveValue("02.02.2026");
  await to.fill("4.2.2026");
  await to.press("Enter");
  await from.fill("4.2.2026");
  await from.press("Enter");
  await expect(page).toHaveURL(/from=2026-02-04/);
  await expect(page).toHaveURL(/to=2026-02-04/);
  await expect(description).toHaveValue("Kalender-Test");
});
