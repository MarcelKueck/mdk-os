"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type DateTimeFormatOptions, useFormatter, useTranslations } from "next-intl";
import { createContext, type KeyboardEvent, type ReactNode, use, useEffect, useId, useRef, useState } from "react";
import { addMonths, monthGrid } from "@/lib/calendar";
import { plainDateInstant } from "@/lib/dates";
import { addDays, periodOf, startOfWeek, today, type PlainDate, type WeekStart } from "@/lib/time-zone";
import { IconButton } from "./Button";

const WeekStartContext = createContext<WeekStart>(1);

/** Gives every calendar inside the configured first weekday (setting timer.weekStartsOn). */
export function WeekStartProvider({ weekStartsOn, children }: { weekStartsOn: WeekStart; children: ReactNode }) {
  return <WeekStartContext value={weekStartsOn}>{children}</WeekStartContext>;
}

/**
 * One month to pick a day from. Weeks start on Monday unless the setting says
 * Sunday, whatever language the browser has. Keys as in the WAI-ARIA date
 * picker: arrows move by a day or a week, Page Up and Page Down by a month
 * (with Shift by a year), Home and End to the start and end of the week, and
 * Enter or Space picks the day. Focus moves to the shown day when it opens.
 */
export function Calendar({
  value,
  min,
  max,
  onSelect,
}: {
  value: PlainDate | null;
  min?: PlainDate;
  max?: PlainDate;
  onSelect: (date: PlainDate) => void;
}) {
  const t = useTranslations("calendar");
  const format = useFormatter();
  const weekStartsOn = use(WeekStartContext);
  const now = today();
  const [focused, setFocused] = useState<PlainDate>(value ?? now);
  const moveFocus = useRef(true);
  const gridRef = useRef<HTMLTableElement>(null);
  const headingId = useId();

  const month = periodOf(focused);
  const days = monthGrid(month, weekStartsOn);
  const weeks = [0, 1, 2, 3, 4, 5].map((w) => days.slice(w * 7, w * 7 + 7));
  const outOfRange = (date: PlainDate) => (min !== undefined && date < min) || (max !== undefined && date > max);
  const label = (date: PlainDate, options: DateTimeFormatOptions) => format.dateTime(plainDateInstant(date), options);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }, [focused]);

  function go(date: PlainDate, { focus = true } = {}) {
    moveFocus.current = focus;
    setFocused(date);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const weekStart = startOfWeek(focused, weekStartsOn);
    const targets: Record<string, () => PlainDate> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      PageUp: () => addMonths(focused, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focused, event.shiftKey ? 12 : 1),
      Home: () => weekStart,
      End: () => addDays(weekStart, 6),
    };
    const target = targets[event.key];
    if (!target) return;
    event.preventDefault();
    go(target());
  }

  return (
    <div className="flex w-[18.5rem] max-w-full flex-col gap-1 p-3">
      <div className="flex items-center justify-between gap-2">
        <IconButton aria-label={t("previousMonth")} title={t("previousMonth")} onClick={() => go(addMonths(focused, -1), { focus: false })}>
          <ChevronLeft size={16} aria-hidden="true" />
        </IconButton>
        <h2 id={headingId} aria-live="polite" className="text-sm font-semibold tracking-tight">
          {label(`${month}-01`, { month: "long", year: "numeric" })}
        </h2>
        <IconButton aria-label={t("nextMonth")} title={t("nextMonth")} onClick={() => go(addMonths(focused, 1), { focus: false })}>
          <ChevronRight size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <table ref={gridRef} role="grid" aria-labelledby={headingId} onKeyDown={onKeyDown} className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {days.slice(0, 7).map((date) => (
              <th key={date} scope="col" abbr={label(date, { weekday: "long" })} className="mono-label h-8 p-0 text-center font-medium text-text-tertiary">
                {label(date, { weekday: "short" }).replace(/\.$/, "")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((date) => {
                const selected = date === value;
                const disabled = outOfRange(date);
                const tone = selected
                  ? "bg-button-bg font-semibold text-button-text hover:bg-white"
                  : disabled
                    ? "cursor-not-allowed text-text-tertiary opacity-40"
                    : `${date.startsWith(month) ? "text-text-primary" : "text-text-tertiary"} hover:bg-border-strong`;
                return (
                  <td key={date} role="gridcell" aria-selected={selected} className="p-0.5">
                    <button
                      type="button"
                      data-date={date}
                      tabIndex={date === focused ? 0 : -1}
                      aria-label={label(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                      aria-current={date === now ? "date" : undefined}
                      aria-disabled={disabled || undefined}
                      onClick={() => {
                        if (!disabled) onSelect(date);
                      }}
                      className={`num flex h-9 w-full items-center justify-center rounded-lg text-[0.8125rem] transition-colors ${tone} ${
                        date === now && !selected ? "font-semibold ring-1 ring-inset ring-text-tertiary" : ""
                      }`}
                    >
                      {Number(date.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 flex border-t border-border-strong pt-2">
        <button
          type="button"
          disabled={outOfRange(now)}
          onClick={() => onSelect(now)}
          className="h-8 rounded-full px-3 text-[0.8125rem] font-semibold text-text-secondary transition-colors hover:bg-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t("today")}
        </button>
      </div>
    </div>
  );
}
