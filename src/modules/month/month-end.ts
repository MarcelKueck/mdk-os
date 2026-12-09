import { and, eq, isNull, lt, or } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { MailAttachment, Mailer } from "@/lib/mailer";
import { ServiceError, type ServiceContext } from "@/lib/service";
import { getSettings, type Settings } from "@/lib/settings";
import { addPeriods, periodOf, periodRange, toLocalDate, toLocalTime, type Period } from "@/lib/time-zone";
import { entriesToCsv, listEntries } from "@/modules/time/service";
import { csvFileName, monthEndEmail } from "./email";
import { monthReports } from "./schema";
import { generateMissingKits, getMonth, refreshReportStatus, type DescriptionWriter, type MonthPage } from "./service";

/**
 * The month-end job: on the send day from the settings (default the 1st), in
 * the morning run from 07:00 Europe/Berlin, it closes the month just ended.
 * It creates the missing invoice kits with their AI descriptions, sends the
 * summary email with the entries as CSV if the setting is on, and stores the
 * summary as it was sent. Once that is done the month is not touched again:
 * entries changed later mark the kits as stale on the month page, and no
 * second email goes out.
 *
 * A failed run (mail server down, function timeout) is tried again on the
 * following mornings, up to six days after the send day. Kits created by the
 * failed run stay and are not created twice. Two runs at the same time cannot
 * both send: the first one claims the month.
 */

export const MONTH_END_HOUR = 7;
export const MONTH_END_RETRY_DAYS = 6;
const CLAIM_MINUTES = 15;

export type MonthEndDeps = {
  mailer: Mailer | null;
  /** The app's address, for the links in the email. */
  baseUrl: string;
  /** The AI writer; null for none. Defaults to the one from settings and environment. */
  writer?: DescriptionWriter | null;
};

export type MonthEndResult =
  | { status: "skipped"; reason: "before_hour" | "not_send_day" | "done" | "running"; period?: Period }
  | { status: "done"; period: Period; generated: number; aiFailed: number; emailed: boolean };

export async function runMonthEnd(ctx: ServiceContext, deps: MonthEndDeps): Promise<MonthEndResult> {
  const now = ctx.now();
  if (Number(toLocalTime(now).slice(0, 2)) < MONTH_END_HOUR) return { status: "skipped", reason: "before_hour" };
  const settings = await getSettings(ctx.db);
  const localDate = toLocalDate(now);
  const day = Number(localDate.slice(8, 10));
  const sendDay = settings["monthEnd.sendDay"];
  if (day < sendDay || day > sendDay + MONTH_END_RETRY_DAYS) return { status: "skipped", reason: "not_send_day" };

  const period = addPeriods(periodOf(localDate), -1);
  const [report] = await ctx.db.select().from(monthReports).where(eq(monthReports.period, period));
  if (report?.snapshot != null) return { status: "skipped", reason: "done", period };
  if (!(await claim(ctx, period, now))) return { status: "skipped", reason: "running", period };

  try {
    const generated = await generateMissingKits(ctx, period, deps.writer === undefined ? {} : { writer: deps.writer });
    const month = await getMonth(ctx.db, period);
    const emailed = settings["monthEnd.sendEmail"];
    if (emailed) await sendSummary(ctx, month, settings, deps);

    const finishedAt = ctx.now();
    await ctx.db.transaction(async (tx) => {
      const [done] = await tx
        .update(monthReports)
        .set({
          snapshot: { summary: month.summary, checks: month.checks },
          ...(emailed ? { emailedAt: finishedAt } : {}),
          jobStartedAt: null,
          updatedAt: finishedAt,
        })
        .where(eq(monthReports.period, period))
        .returning({ id: monthReports.id });
      await refreshReportStatus(tx, period, finishedAt);
      await writeAudit(tx, ctx.actor, {
        action: "month_end",
        entity: "month_report",
        entityId: done?.id ?? null,
        payload: {
          period,
          kits: generated.generated.map((k) => k.clientName),
          skipped: generated.skipped.filter((k) => k.reason === "missingRate").map((k) => k.clientName),
          emailed,
        },
      });
    });
    return {
      status: "done",
      period,
      generated: generated.generated.length,
      aiFailed: generated.generated.reduce((sum, k) => sum + k.ai.failed, 0),
      emailed,
    };
  } catch (error) {
    await release(ctx, period, now);
    throw error;
  }
}

/**
 * Sends the summary of the month just ended as a test, from the settings
 * page: the same email as at month-end, marked as a test. Changes nothing
 * but the audit log.
 */
export async function sendTestSummary(ctx: ServiceContext, deps: Omit<MonthEndDeps, "writer">): Promise<{ period: Period; recipient: string }> {
  const settings = await getSettings(ctx.db);
  const period = addPeriods(periodOf(toLocalDate(ctx.now())), -1);
  const month = await getMonth(ctx.db, period);
  await sendSummary(ctx, month, settings, deps, { test: true });
  const recipient = settings["monthEnd.recipient"];
  await ctx.db.transaction((tx) =>
    writeAudit(tx, ctx.actor, { action: "send_test", entity: "month_report", entityId: null, payload: { period } }),
  );
  return { period, recipient };
}

async function sendSummary(
  ctx: ServiceContext,
  month: MonthPage,
  settings: Settings,
  deps: Omit<MonthEndDeps, "writer">,
  { test = false }: { test?: boolean } = {},
): Promise<void> {
  if (!deps.mailer) throw new ServiceError("MAIL_NOT_CONFIGURED");
  const locale = settings["language.interface"];
  const attachCsv = settings["monthEnd.attachCsv"];
  const email = monthEndEmail({
    locale,
    summary: month.summary,
    checks: month.checks,
    kits: month.kits,
    baseUrl: deps.baseUrl,
    includeTexts: settings["monthEnd.includeInvoiceTexts"],
    csvAttached: attachCsv,
    test,
  });
  const attachments: MailAttachment[] = attachCsv
    ? [
        {
          filename: csvFileName(month.period, locale),
          content: entriesToCsv(await listEntries(ctx.db, periodRange(month.period)), locale),
          contentType: "text/csv; charset=utf-8",
        },
      ]
    : [];
  try {
    await deps.mailer.send({ to: settings["monthEnd.recipient"], ...email, attachments });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Mail delivery failed";
    throw new ServiceError("MAIL_FAILED", message, { details: { message: message.slice(0, 300) } });
  }
}

/** Takes the month for this run, unless it is done or another run started less than 15 minutes ago. */
async function claim(ctx: ServiceContext, period: Period, now: Date): Promise<boolean> {
  const expired = new Date(now.getTime() - CLAIM_MINUTES * 60_000);
  const rows = await ctx.db
    .insert(monthReports)
    .values({ period, jobStartedAt: now, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: monthReports.period,
      set: { jobStartedAt: now, updatedAt: now },
      setWhere: and(isNull(monthReports.snapshot), or(isNull(monthReports.jobStartedAt), lt(monthReports.jobStartedAt, expired))),
    })
    .returning({ id: monthReports.id });
  return rows.length > 0;
}

/** Gives the month back after a failed run, so the next run can try again at once. */
async function release(ctx: ServiceContext, period: Period, startedAt: Date): Promise<void> {
  try {
    await ctx.db
      .update(monthReports)
      .set({ jobStartedAt: null })
      .where(and(eq(monthReports.period, period), eq(monthReports.jobStartedAt, startedAt)));
  } catch (error) {
    // The claim expires on its own after 15 minutes.
    console.error("Releasing the month-end claim failed", error);
  }
}
