import { expect, test, type Locator } from "@playwright/test";
import { openApp } from "./account";

/** Saving shows the new value at once; the field or bar is busy until the server confirms it. */
async function saved(locator: Locator): Promise<void> {
  await expect(locator).not.toHaveAttribute("aria-busy", "true");
}

test("start the timer, stop it and edit the entry", async ({ page }) => {
  await openApp(page);

  const bar = page.getByRole("region", { name: "Timer" });
  await bar.getByRole("textbox", { name: "Beschreibung" }).fill("Smoke-Test: Timer");
  await bar.getByRole("button", { name: "Start" }).click();
  await expect(bar.getByRole("button", { name: "Stopp" })).toBeVisible();
  await expect(bar.getByRole("timer")).toHaveText(/^0:00:\d\d$/);
  await expect(page).toHaveTitle(/^▶ 0:00:\d\d · Smoke-Test: Timer$/);
  // The running entry's fields unlock once the server has it.
  await saved(bar);
  await expect(bar.getByRole("textbox", { name: "Beschreibung" })).toBeEnabled();

  // The timer lives on the server: it survives a reload.
  await page.reload();
  await expect(bar.getByRole("button", { name: "Stopp" })).toBeVisible();
  await expect(bar.getByRole("textbox", { name: "Beschreibung" })).toHaveValue("Smoke-Test: Timer");

  await bar.getByRole("button", { name: "Stopp" }).click();
  await expect(bar.getByRole("button", { name: "Start" })).toBeVisible();
  await saved(bar);

  // The stopped entry is the first in the list.
  const list = page.getByRole("main");
  const description = list.getByRole("textbox", { name: "Beschreibung" }).first();
  await expect(description).toHaveValue("Smoke-Test: Timer");

  // Edit in place: description, then duration; the end time follows.
  await description.fill("Smoke-Test: bearbeitet");
  await description.press("Enter");
  await saved(description);
  await expect(description).toHaveValue("Smoke-Test: bearbeitet");
  const start = await list.getByRole("textbox", { name: "Start" }).first().inputValue();
  const duration = list.getByRole("textbox", { name: "Dauer" }).first();
  await duration.fill("1:30");
  await duration.press("Enter");
  await saved(duration);
  await expect(duration).toHaveValue("1:30");
  await expect(page.getByText("Das hat nicht geklappt")).toHaveCount(0);

  await page.reload();
  await expect(list.getByRole("textbox", { name: "Beschreibung" }).first()).toHaveValue("Smoke-Test: bearbeitet");
  await expect(list.getByRole("textbox", { name: "Dauer" }).first()).toHaveValue("1:30");
  const [h, m] = start.split(":").map(Number) as [number, number];
  const end = (h * 60 + m + 90) % 1440;
  const expectedEnd = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
  await expect(list.getByRole("textbox", { name: "Ende" }).first()).toHaveValue(expectedEnd);
});
