import { defineConfig } from "drizzle-kit";

try {
  process.loadEnvFile(".env");
} catch {
  // No .env file: rely on the environment.
}

/**
 * Every module's schema.ts is picked up by the globs, so a new module needs no
 * registration here.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/db/enums.ts", "./src/modules/*/schema.ts", "./src/lib/*/schema.ts"],
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://mdk:mdk@localhost:5432/mdk_os",
  },
  strict: true,
  verbose: true,
});
