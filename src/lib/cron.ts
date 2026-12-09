import { createHash, timingSafeEqual } from "node:crypto";
import { getDb } from "@/db/client";
import { createContext, SYSTEM_ACTORS, type ServiceContext } from "@/lib/service";

/**
 * Scheduled work runs through two plain HTTP routes, /api/cron/morning and
 * /api/cron/evening, so any scheduler works: Vercel Cron, a GitHub Action, or
 * crontab with curl on a VPS. Each call needs `Authorization: Bearer
 * <CRON_SECRET>`.
 */
export type CronSlot = "morning" | "evening";

export type CronJob = {
  name: string;
  run: (ctx: ServiceContext) => Promise<unknown>;
};

/** Jobs per slot. The month-end job and the forgotten-timer warning arrive in phase 3. */
const jobs: Record<CronSlot, CronJob[]> = {
  morning: [],
  evening: [],
};

function secretsMatch(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function handleCron(slot: CronSlot, request: Request): Promise<Response> {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return Response.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (!secretsMatch(provided, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ctx = createContext(getDb(), SYSTEM_ACTORS.cron);
  const results: { job: string; ok: boolean; error?: string }[] = [];
  for (const job of jobs[slot]) {
    try {
      await job.run(ctx);
      results.push({ job: job.name, ok: true });
    } catch (error) {
      console.error(`Cron job ${job.name} failed`, error);
      results.push({ job: job.name, ok: false, error: error instanceof Error ? error.message : "failed" });
    }
  }
  const ok = results.every((r) => r.ok);
  return Response.json({ slot, ok, results }, { status: ok ? 200 : 500 });
}
