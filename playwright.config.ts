import { defineConfig, devices } from "@playwright/test";
import { SESSION_FILE } from "./e2e/account";
import { LEXWARE_MOCK_KEY, LEXWARE_MOCK_PORT } from "./e2e/lexware-mock";
import { e2eDatabaseUrl, loadDotEnv } from "./tests/env";

loadDotEnv();

const port = Number(process.env.E2E_PORT ?? 3200);
const baseURL = `http://localhost:${port}`;

/**
 * Smoke tests run against the production build (`pnpm build` first) on a
 * separate port and database. The global setup resets that database and
 * creates the account with two-factor login through the real API; the tests
 * start with its session, except the shell test, which logs in and out.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    storageState: SESSION_FILE,
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm start --port ${port}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: e2eDatabaseUrl(),
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-0123456789",
      SETUP_TOKEN: "e2e-setup-token",
      CRON_SECRET: "e2e-cron-secret",
      // Lexware is the mock that e2e/lexware.spec.ts starts; AI and email stay off whatever .env says.
      LEXWARE_API_KEY: LEXWARE_MOCK_KEY,
      LEXWARE_API_URL: `http://localhost:${LEXWARE_MOCK_PORT}`,
      LEXWARE_APP_URL: `http://localhost:${LEXWARE_MOCK_PORT}/app`,
      ANTHROPIC_API_KEY: "",
      ANTHROPIC_AUTH_TOKEN: "",
      SMTP_HOST: "",
      RESEND_API_KEY: "",
    },
  },
});
