import { afterAll } from "vitest";
import { closeDb } from "@/db/client";
import { loadDotEnv, testDatabaseUrl } from "./env";

// Runs in every test file before its imports are used: all database access,
// including getDb() inside the code under test, goes to the test database.
loadDotEnv();
process.env.DATABASE_URL = testDatabaseUrl();

afterAll(async () => {
  await closeDb();
});
