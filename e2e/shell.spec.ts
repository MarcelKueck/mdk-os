import { expect, test } from "@playwright/test";
import { logIn } from "./account";

// This test is about logging in and out, so it starts without the stored session.
test.use({ storageState: { cookies: [], origins: [] } });

test("log in with password and TOTP, see the shell in German and English, log out", async ({ page }) => {
  await logIn(page);

  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.getByRole("link", { name: "Zeiten" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Kunden" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Zeiten" })).toBeVisible();

  await page.getByRole("button", { name: "English" }).first().click();
  await expect(page).toHaveURL(/\/en\/time$/);
  await expect(page.getByRole("heading", { level: 1, name: "Time" })).toBeVisible();

  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/en\/settings$/);
  await expect(page.getByText("Active", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).first().click();
  await expect(page).toHaveURL(/\/en\/login$/);
  await page.goto("/en/time");
  await expect(page).toHaveURL(/\/en\/login\?next=%2Fen%2Ftime$/);
});
