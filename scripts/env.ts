/** Loads .env for local scripts when present; the environment always wins. */
export function loadEnv(file = ".env"): void {
  try {
    process.loadEnvFile(file);
  } catch {
    // No file: use the environment as it is.
  }
}
