import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import * as OTPAuth from "otpauth";

/** The account the global setup creates for the smoke tests. */
export const ACCOUNT = {
  name: "Smoke Test",
  email: "smoke@example.com",
  password: "e2e-password-long-enough",
};

export const SETUP_TOKEN = "e2e-setup-token";
export const ACCOUNT_FILE = path.join(__dirname, ".auth", "account.json");
/** The session the global setup leaves behind, used by every test that is not about logging in. */
export const SESSION_FILE = path.join(__dirname, ".auth", "session.json");

export type StoredAccount = typeof ACCOUNT & { totpSecret: string };

export function storedAccount(): StoredAccount {
  return JSON.parse(readFileSync(ACCOUNT_FILE, "utf8")) as StoredAccount;
}

export function totpCode(secret: string): string {
  return new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30 }).generate();
}

/**
 * Opens an app page with the stored session. The login form is left to the
 * shell test: the sign-in route allows five attempts a minute, fewer than
 * the smoke tests.
 */
export async function openApp(page: Page, target = "/de/zeiten"): Promise<void> {
  await page.goto(target);
  await expect(page).toHaveURL(new RegExp(`${target}$`));
}

/** Logs in through the login page with password and the current TOTP code. */
export async function logIn(page: Page, target = "/de/zeiten"): Promise<void> {
  const account = storedAccount();
  await page.goto(target);
  await expect(page).toHaveURL(/\/de\/anmelden/);
  await page.getByLabel("E-Mail").fill(account.email);
  await page.getByLabel("Passwort").fill(account.password);
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByLabel("Code").fill(totpCode(account.totpSecret));
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page).toHaveURL(new RegExp(`${target}$`));
}
