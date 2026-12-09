/**
 * Seeds the start data from the plan: 4motionsports GmbH, Kürschners
 * Politikdatenbank and the internal client "MDK intern". Safe to run again:
 * it only creates what is missing and never overwrites edits.
 * Usage: pnpm db:seed
 */
import { loadEnv } from "./env";

loadEnv();

async function main() {
  // Imported after the environment is loaded, so the database URL is set.
  const { closeDb, getDb } = await import("../src/db/client");
  const { createContext, SYSTEM_ACTORS } = await import("../src/lib/service");
  const { seedCrm } = await import("../src/modules/crm/seed");
  try {
    const report = await seedCrm(createContext(getDb(), SYSTEM_ACTORS.seed));
    for (const item of report.created) console.log(`created   ${item}`);
    for (const item of report.existing) console.log(`unchanged ${item}`);
  } finally {
    await closeDb();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
