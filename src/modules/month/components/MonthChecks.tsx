import { CircleCheck, TriangleAlert } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { NoValue } from "@/components/ui/NoValue";
import { TagPill } from "@/components/ui/TagPill";
import { Link } from "@/i18n/navigation";
import { plainDateInstant } from "@/lib/dates";
import { formatDuration } from "@/modules/time/duration";
import { issueCount, type CheckEntry, type MonthChecks as Checks } from "../service";

/** Step 1 of month-end: what to fix before invoicing. Each point links to its fix. */
export async function MonthChecks({ checks }: { checks: Checks }) {
  const t = await getTranslations("month.checks");
  const format = await getFormatter();
  const count = issueCount(checks);
  const day = (date: string) => format.dateTime(plainDateInstant(date), { weekday: "short", day: "2-digit", month: "2-digit" });

  const entryList = (entries: CheckEntry[]) => (
    <ul className="flex flex-col gap-1">
      {entries.map((entry) => (
        <li key={entry.id}>
          <Link
            href={{ pathname: "/time", query: { from: entry.date, to: entry.date } }}
            className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] gap-2 rounded-md px-1 py-0.5 text-[0.8125rem] hover:bg-bg-tertiary/60"
          >
            <span className="num text-text-tertiary">{day(entry.date)}</span>
            <span className="truncate text-text-secondary">
              {entry.description || <NoValue />}
              {entry.projectName ? <span className="text-text-tertiary"> · {entry.projectName}</span> : null}
            </span>
            <span className="num text-right text-text-secondary">{formatDuration(entry.minutes)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  const groups: { key: string; title: string; hint: string; body: ReactNode }[] = [];
  if (checks.runningTimer) {
    groups.push({
      key: "running",
      title: t("runningTimer"),
      hint: t("runningTimerHint", { start: format.dateTime(checks.runningTimer.startedAt, { dateStyle: "medium", timeStyle: "short" }) }),
      body: (
        <Link href="/time" className="text-link text-[0.8125rem]">
          {t("openTime")}
        </Link>
      ),
    });
  }
  if (checks.noProject.length > 0) {
    groups.push({ key: "noProject", title: t("noProject"), hint: t("noProjectHint"), body: entryList(checks.noProject) });
  }
  if (checks.noDescription.length > 0) {
    groups.push({ key: "noDescription", title: t("noDescription"), hint: t("noDescriptionHint"), body: entryList(checks.noDescription) });
  }
  if (checks.overlaps.length > 0) {
    groups.push({ key: "overlaps", title: t("overlaps"), hint: t("overlapsHint"), body: entryList(checks.overlaps) });
  }
  if (checks.missingRate.length > 0) {
    groups.push({
      key: "missingRate",
      title: t("missingRate"),
      hint: t("missingRateHint"),
      body: (
        <ul className="flex flex-col gap-1">
          {checks.missingRate.map((p) => (
            <li key={p.projectId}>
              <Link href={{ pathname: "/projects/[id]", params: { id: p.projectId } }} className="text-link text-[0.8125rem]">
                {p.clientName} · {p.projectName}
              </Link>
            </li>
          ))}
        </ul>
      ),
    });
  }

  return (
    <Card>
      <CardHeader title={t("title")} actions={count > 0 ? <TagPill tone="warning">{t("count", { count })}</TagPill> : null} />
      {groups.length === 0 ? (
        <p className="flex items-center gap-2 px-5 py-4 text-sm text-success">
          <CircleCheck size={16} aria-hidden="true" />
          {t("ok")}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {groups.map((group) => (
            <li key={group.key} className="flex flex-col gap-2 px-5 py-3">
              <p className="flex items-center gap-2 text-sm font-medium text-warning">
                <TriangleAlert size={15} aria-hidden="true" />
                {group.title}
              </p>
              <p className="text-[0.8125rem] text-text-tertiary">{group.hint}</p>
              {group.body}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
