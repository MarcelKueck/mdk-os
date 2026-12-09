import { createHash, timingSafeEqual } from "node:crypto";
import { getDb } from "@/db/client";
import { appBaseUrl } from "@/lib/email";
import { createLexwareClient } from "@/lib/lexware";
import { createMailer } from "@/lib/mailer";
import { createContext, SYSTEM_ACTORS, type ServiceContext } from "@/lib/service";
import { syncLexwareKits } from "@/modules/month/lexware";
import { runMonthEnd } from "@/modules/month/month-end";
import { warnForgottenTimer } from "@/modules/time/forgotten";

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

const monthEnd: CronJob = {
  name: "month-end",
  run: (ctx) => runMonthEnd(ctx, { mailer: createMailer(), baseUrl: appBaseUrl() }),
};

const forgottenTimer: CronJob = {
  name: "forgotten-timer",
  run: (ctx) => warnForgottenTimer(ctx, { mailer: createMailer(), baseUrl: appBaseUrl() }),
};

/** Invoice numbers and payments from Lexware. Cheap, so it runs in every slot without a time check. */
const lexwareSync: CronJob = {
  name: "lexware-sync",
  run: (ctx) => syncLexwareKits(ctx, { lexware: createLexwareClient() }),
};

/**
 * Jobs per slot. The morning run is meant for 07:00 and the evening run for
 * 20:00 Europe/Berlin. Each job checks the local time and the day itself, so
 * a scheduler in UTC can call a slot twice, an hour apart, to cover summer
 * and winter time: a second call finds nothing left to do.
 */
export const CRON_JOBS: Record<CronSlot, CronJob[]> = {
  morning: [monthEnd, forgottenTimer, lexwareSync],
  evening: [forgottenTimer, lexwareSync],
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
  const results: { job: string; ok: boolean; result?: unknown; error?: string }[] = [];
  for (const job of CRON_JOBS[slot]) {
    try {
      const result = await job.run(ctx);
      results.push({ job: job.name, ok: true, result });
    } catch (error) {
      console.error(`Cron job ${job.name} failed`, error);
      results.push({ job: job.name, ok: false, error: error instanceof Error ? error.message : "failed" });
    }
  }
  const ok = results.every((r) => r.ok);
  return Response.json({ slot, ok, results }, { status: ok ? 200 : 500 });
}
