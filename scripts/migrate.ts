/**
 * Applies pending migrations from ./drizzle to the database.
 * Usage: pnpm db:migrate
 *
 * Uses DATABASE_URL_UNPOOLED when it is set (Neon on Vercel sets it), because
 * schema changes belong on a direct connection rather than a pooler.
 * On Vercel every build runs this first (vercel.json). Preview builds skip it,
 * so a branch never changes the production database.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { forPostgresJs } from "../src/db/url";
import { loadEnv } from "./env";

loadEnv();

async function main() {
  if (process.env.VERCEL_ENV === "preview") {
    console.log("Preview deployment: migrations skipped. Production deployments apply them.");
    return;
  }
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  // Like the app's client, no prepared statements, so a pooled URL works too.
  const sql = postgres(forPostgresJs(url), { max: 1, prepare: false, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
    console.log("Migrations applied.");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
