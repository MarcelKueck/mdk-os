"use client";

import { CalendarDays, Copy, Lock, Play, Trash2, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { IconButton } from "@/components/ui/Button";
import { InlineInput } from "@/components/ui/InlineInput";
import { TagPill } from "@/components/ui/TagPill";
import { useToast } from "@/components/ui/Toast";
import { useRunAction } from "@/components/ui/use-action";
import { plainDateInstant } from "@/lib/dates";
import { addDays, startOfWeek, toLocalTime, today, type WeekStart } from "@/lib/time-zone";
import { ProjectPicker } from "@/modules/crm/components/ProjectPicker";
import type { ProjectOptionGroup } from "@/modules/crm/service";
import { deleteEntryAction, duplicateEntryAction, restoreEntryAction, updateEntryAction } from "../actions";
import { formatDuration, parseDuration, parseTimeOfDay } from "../duration";
import type { EntryPatch, EntryRow, WeekGroup } from "../service";
import { BillableToggle } from "./TimerBar";
import { useTimer } from "./TimerProvider";

/**
 * Entries grouped by week and day, newest first, with day and week totals.
 * Every field is edited in place.
 */
export function EntryList({
  weeks,
  overlaps,
  options,
  weekStartsOn,
}: {
  weeks: WeekGroup[];
  overlaps: string[];
  options: ProjectOptionGroup[];
  weekStartsOn: WeekStart;
}) {
  const t = useTranslations("time");
  const format = useFormatter();
  const overlapping = new Set(overlaps);
  const date = today();
  const thisWeek = startOfWeek(date, weekStartsOn);

  const weekLabel = (start: string, end: string) => {
    if (start === thisWeek) return t("list.thisWeek");
    if (start === addDays(thisWeek, -7)) return t("list.lastWeek");
    return format.dateTimeRange(plainDateInstant(start), plainDateInstant(end), { day: "numeric", month: "short", year: "numeric" });
  };
  const dayLabel = (day: string) => {
    const formatted = format.dateTime(plainDateInstant(day), { weekday: "short", day: "numeric", month: "short" });
    if (day === date) return `${t("list.today")} · ${formatted}`;
    if (day === addDays(date, -1)) return `${t("list.yesterday")} · ${formatted}`;
    return formatted;
  };

  return (
    <div className="flex flex-col gap-6">
      {weeks.map((week) => (
        <section key={week.start} aria-label={weekLabel(week.start, week.end)} className="flex flex-col gap-3">
          <header className="flex items-baseline justify-between gap-3 px-1">
            <h2 className="mono-label text-text-secondary">{weekLabel(week.start, week.end)}</h2>
            <p className="text-[0.8125rem] text-text-tertiary">
              {t("list.weekTotal")} <span className="num ml-1.5 text-sm font-medium text-text-primary">{formatDuration(week.totalMinutes)}</span>
            </p>
          </header>
          {week.days.map((day) => (
            <div key={day.date} className="rounded-card border border-border bg-bg-secondary">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 sm:px-5">
                <h3 className="text-sm font-medium">{dayLabel(day.date)}</h3>
                <p className="num text-sm text-text-secondary" aria-label={t("list.dayTotalLabel", { hours: formatDuration(day.totalMinutes) })}>
                  {formatDuration(day.totalMinutes)}
                </p>
              </div>
              <ul className="divide-y divide-border">
                {day.entries.map((entry) => (
                  <EntryItem key={entry.id} entry={entry} options={options} overlaps={overlapping.has(entry.id)} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function EntryItem({ entry, options, overlaps }: { entry: EntryRow; options: ProjectOptionGroup[]; overlaps: boolean }) {
  const t = useTranslations("time.entry");
  const tt = useTranslations("timer");
  const run = useRunAction();
  const toast = useToast();
  const timer = useTimer();
  const [hidden, setHidden] = useState(false);
  const [, startTransition] = useTransition();
  const [projectId, setOptimisticProject] = useOptimistic(entry.projectId);
  const [billable, setOptimisticBillable] = useOptimistic(entry.billable);
  const dateRef = useRef<HTMLInputElement>(null);
  const locked = entry.locked;
  const label = entry.description || t("noDescription");

  const patch = (input: EntryPatch) => run(updateEntryAction(entry.id, input));

  function remove() {
    setHidden(true);
    startTransition(async () => {
      const done = await run(deleteEntryAction(entry.id));
      if (!done) return setHidden(false);
      toast.show({
        message: t("deleted"),
        duration: 10_000,
        action: { label: t("undo"), onClick: () => void run(restoreEntryAction(entry.id), { success: t("restored") }) },
      });
    });
  }

  if (hidden) return null;

  return (
    // Phones: description and duration, then project, billable, times and
    // date, then the actions. From md on, one line in DOM order.
    <li className="group flex flex-wrap items-center gap-x-1.5 gap-y-1 px-2 py-2 sm:px-3 md:flex-nowrap">
      <InlineInput
        value={entry.description}
        onCommit={(description) => patch({ description })}
        label={t("description")}
        placeholder={t("noDescription")}
        disabled={locked}
        maxLength={2000}
        className="order-1 h-8 min-w-0 flex-1 basis-[calc(100%-4.75rem)] text-sm md:order-none md:basis-auto"
      />
      <div className="order-3 flex min-w-0 flex-1 basis-28 items-center gap-1.5 md:order-none md:w-56 md:flex-none md:basis-auto">
        <ProjectPicker
          variant="inline"
          groups={options}
          value={projectId}
          onChange={(next) =>
            startTransition(async () => {
              setOptimisticProject(next);
              await patch({ projectId: next });
            })
          }
          disabled={locked}
          label={tt("project")}
          className="min-w-0 flex-1"
        />
        {overlaps ? (
          <span title={t("overlap")} className="inline-flex shrink-0 text-warning">
            <TriangleAlert size={15} aria-hidden="true" />
            <span className="sr-only">{t("overlap")}</span>
          </span>
        ) : null}
      </div>
      <BillableToggle
        size="sm"
        className="order-4 md:order-none"
        billable={billable}
        disabled={locked}
        onToggle={() =>
          startTransition(async () => {
            setOptimisticBillable(!billable);
            await patch({ billable: !billable });
          })
        }
      />
      <div className="order-5 flex items-center md:order-none">
        <InlineInput
          value={entry.startedAt ? toLocalTime(entry.startedAt) : ""}
          normalize={(v) => parseTimeOfDay(v) ?? v}
          onCommit={(start) => patch({ start })}
          label={t("start")}
          placeholder="–"
          disabled={locked}
          inputMode="numeric"
          className="num h-8 w-[3.75rem] text-center text-[0.8125rem] text-text-secondary"
        />
        <span aria-hidden="true" className="text-text-tertiary">
          –
        </span>
        <InlineInput
          value={entry.endedAt ? toLocalTime(entry.endedAt) : ""}
          normalize={(v) => parseTimeOfDay(v) ?? v}
          onCommit={(end) => patch({ end })}
          label={t("end")}
          placeholder="–"
          disabled={locked}
          inputMode="numeric"
          className="num h-8 w-[3.75rem] text-center text-[0.8125rem] text-text-secondary"
        />
      </div>
      <span className="relative order-6 inline-flex md:order-none">
        <IconButton aria-label={t("changeDate")} title={t("changeDate")} disabled={locked} onClick={() => openPicker(dateRef.current)}>
          <CalendarDays size={15} aria-hidden="true" />
        </IconButton>
        <input
          ref={dateRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={entry.localDate}
          onChange={(event) => {
            if (event.target.value && event.target.value !== entry.localDate) void patch({ date: event.target.value });
          }}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      </span>
      <InlineInput
        value={formatDuration(entry.durationMinutes ?? 0)}
        normalize={(v) => {
          const minutes = parseDuration(v);
          return minutes === null ? v : formatDuration(minutes);
        }}
        onCommit={(duration) => patch({ duration })}
        label={t("duration")}
        disabled={locked}
        inputMode="decimal"
        className="num order-2 h-8 w-16 text-right text-sm font-medium md:order-none"
      />
      <div className="order-7 ml-auto flex items-center md:order-none md:ml-0 md:opacity-60 md:transition-opacity md:group-focus-within:opacity-100 md:group-hover:opacity-100">
        {locked ? (
          <span title={t("locked")} className="inline-flex h-8 w-8 items-center justify-center text-text-tertiary">
            <Lock size={14} aria-hidden="true" />
            <span className="sr-only">{t("locked")}</span>
          </span>
        ) : null}
        {entry.billed ? <TagPill className="mr-1">{t("billed")}</TagPill> : null}
        <IconButton aria-label={t("continue", { description: label })} title={t("continueShort")} onClick={() => timer.continueEntry(entry.id)}>
          <Play size={14} aria-hidden="true" />
        </IconButton>
        <IconButton
          aria-label={t("duplicate", { description: label })}
          title={t("duplicateShort")}
          onClick={() => startTransition(async () => void (await run(duplicateEntryAction(entry.id), { success: t("duplicated") })))}
        >
          <Copy size={14} aria-hidden="true" />
        </IconButton>
        <IconButton aria-label={t("delete", { description: label })} title={t("deleteShort")} disabled={locked} onClick={remove}>
          <Trash2 size={14} aria-hidden="true" />
        </IconButton>
      </div>
    </li>
  );
}

/** Opens the browser's date picker; older browsers just focus the field. */
function openPicker(input: HTMLInputElement | null) {
  if (!input) return;
  try {
    input.showPicker();
  } catch {
    input.focus();
  }
}
