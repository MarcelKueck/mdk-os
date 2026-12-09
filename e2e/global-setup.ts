import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { request, type FullConfig } from "@playwright/test";
import { e2eDatabaseUrl, loadDotEnv } from "../tests/env";
import { resetDatabase } from "../tests/reset-database";
import { ACCOUNT, ACCOUNT_FILE, SESSION_FILE, SETUP_TOKEN, totpCode, type StoredAccount } from "./account";

/**
 * Runs after the web server is up: resets the e2e database, then creates the
 * single account and turns on two-factor login through the same API the setup
 * pages use. The TOTP secret is stored for the tests to compute codes, and
 * the session from the setup, which has two-factor login on, for the tests
 * that do not log in themselves.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  loadDotEnv();
  await resetDatabase(e2eDatabaseUrl());

  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error("baseURL is not configured");
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
  try {
    const signUp = await api.post("/api/auth/sign-up/email", {
      data: ACCOUNT,
      headers: { "x-setup-token": SETUP_TOKEN },
    });
    if (!signUp.ok()) throw new Error(`Sign-up failed: ${signUp.status()} ${await signUp.text()}`);

    const enable = await api.post("/api/auth/two-factor/enable", { data: { password: ACCOUNT.password } });
    if (!enable.ok()) throw new Error(`Enabling 2FA failed: ${enable.status()} ${await enable.text()}`);
    const { totpURI } = (await enable.json()) as { totpURI: string };
    const totpSecret = new URL(totpURI).searchParams.get("secret");
    if (!totpSecret) throw new Error("No TOTP secret in the enrolment response");

    const verify = await api.post("/api/auth/two-factor/verify-totp", { data: { code: totpCode(totpSecret) } });
    if (!verify.ok()) throw new Error(`Verifying the TOTP code failed: ${verify.status()} ${await verify.text()}`);

    await mkdir(path.dirname(ACCOUNT_FILE), { recursive: true });
    const stored: StoredAccount = { ...ACCOUNT, totpSecret };
    await writeFile(ACCOUNT_FILE, JSON.stringify(stored, null, 2));
    await api.storageState({ path: SESSION_FILE });
  } finally {
    await api.dispose();
  }
}
