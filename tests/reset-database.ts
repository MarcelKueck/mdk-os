import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/** Drops everything in the database and applies all migrations from scratch. */
export async function resetDatabase(url: string): Promise<void> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe("drop schema if exists drizzle cascade; drop schema if exists public cascade; create schema public;");
    await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
  } finally {
    await sql.end({ timeout: 5 });
  }
}
