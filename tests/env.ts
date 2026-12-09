/**
 * Vitest and Playwright drop and recreate the schema of their database. These
 * guards make sure that can never hit the development or production database.
 */
export function loadDotEnv(): void {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: CI passes the variables directly.
  }
}

export function guardedDatabaseUrl(variable: string, fallback: string, marker: RegExp): string {
  const url = process.env[variable] || fallback;
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!marker.test(name)) {
    throw new Error(
      `${variable} points to the database "${name}". Tests reset that database, so its name must match ${marker}.`,
    );
  }
  return url;
}

export function testDatabaseUrl(): string {
  return guardedDatabaseUrl("TEST_DATABASE_URL", "postgres://mdk:mdk@localhost:5432/mdk_os_test", /_test$/);
}

export function e2eDatabaseUrl(): string {
  return guardedDatabaseUrl("E2E_DATABASE_URL", "postgres://mdk:mdk@localhost:5432/mdk_os_e2e", /_e2e$/);
}
