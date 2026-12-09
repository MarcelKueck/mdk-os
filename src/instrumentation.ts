/**
 * Runs once when the server starts. In production a missing or weak variable
 * stops the start with a clear message instead of failing on the first request.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  // `next build` needs no secrets; the check applies when the server starts.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const problems: string[] = [];
  if (!process.env.DATABASE_URL) problems.push("DATABASE_URL is not set");
  if ((process.env.BETTER_AUTH_SECRET ?? "").length < 32) {
    problems.push("BETTER_AUTH_SECRET must be at least 32 characters");
  }
  if (!process.env.BETTER_AUTH_URL) problems.push("BETTER_AUTH_URL is not set");
  if (problems.length > 0) {
    throw new Error(`MDK OS cannot start: ${problems.join("; ")}. See .env.example.`);
  }
}
