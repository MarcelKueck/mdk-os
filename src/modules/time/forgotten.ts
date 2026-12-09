import { and, eq } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { auditLog } from "@/lib/audit/schema";
import type { Mailer } from "@/lib/mailer";
import { ServiceError, type ServiceContext } from "@/lib/service";
import { getSettings } from "@/lib/settings";
import { forgottenTimerEmail } from "./email";
import { getRunningTimer } from "./service";

/**
 * The forgotten-timer warning: when the timer has been running longer than
 * the setting (default 10 hours), one email goes to the summary recipient.
 * Runs in the morning and in the evening, so a timer forgotten in the
 * afternoon is caught the next morning at the latest. Each timer is warned
 * about once; the audit log remembers it. The timer bar shows the same
 * warning in the app, with or without email.
 */

const WARN_ACTION = "warn_forgotten";

export type ForgottenTimerDeps = { mailer: Mailer | null; baseUrl: string };

export type ForgottenTimerResult = {
  status: "no_timer" | "below_limit" | "already_warned" | "mail_not_configured" | "warned";
  entryId?: string;
};

export async function warnForgottenTimer(ctx: ServiceContext, deps: ForgottenTimerDeps): Promise<ForgottenTimerResult> {
  const running = await getRunningTimer(ctx.db);
  if (!running?.startedAt) return { status: "no_timer" };
  const entryId = running.id;
  const settings = await getSettings(ctx.db);
  const limit = settings["timer.forgottenAfterHours"];
  const hours = Math.floor((ctx.now().getTime() - running.startedAt.getTime()) / 3_600_000);
  if (hours < limit) return { status: "below_limit", entryId };

  const [warned] = await ctx.db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.entity, "time_entry"), eq(auditLog.entityId, entryId), eq(auditLog.action, WARN_ACTION)))
    .limit(1);
  if (warned) return { status: "already_warned", entryId };
  if (!deps.mailer) return { status: "mail_not_configured", entryId };

  const email = forgottenTimerEmail({
    locale: settings["language.interface"],
    startedAt: running.startedAt,
    hours,
    thresholdHours: limit,
    description: running.description,
    projectName: running.project?.name ?? null,
    clientName: running.project?.clientName ?? null,
    baseUrl: deps.baseUrl,
  });
  try {
    await deps.mailer.send({ to: settings["monthEnd.recipient"], ...email });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Mail delivery failed";
    throw new ServiceError("MAIL_FAILED", message, { details: { message: message.slice(0, 300) } });
  }
  await ctx.db.transaction((tx) =>
    writeAudit(tx, ctx.actor, {
      action: WARN_ACTION,
      entity: "time_entry",
      entityId: entryId,
      payload: { startedAt: running.startedAt, hours },
    }),
  );
  return { status: "warned", entryId };
}
