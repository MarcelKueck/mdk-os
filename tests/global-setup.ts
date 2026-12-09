import { loadDotEnv, testDatabaseUrl } from "./env";
import { resetDatabase } from "./reset-database";

/** Runs once before all test files: a fresh, fully migrated test database. */
export default async function setup(): Promise<void> {
  loadDotEnv();
  await resetDatabase(testDatabaseUrl());
}
