import { toHundredths, type Decimal } from "@/lib/decimal";
import { formatDuration } from "@/modules/time/duration";

/** Used hours against the project's hour budget. Turns amber from 80 %. */
export function BudgetBar({
  usedMinutes,
  budgetHours,
  label,
  compact = false,
}: {
  usedMinutes: number;
  budgetHours: Decimal;
  /** Accessible description, e.g. "12:30 von 40:00 Stunden". */
  label: string;
  compact?: boolean;
}) {
  const budgetMinutes = Number((toHundredths(budgetHours) * 60n) / 100n);
  const ratio = budgetMinutes > 0 ? usedMinutes / budgetMinutes : 0;
  const percent = Math.round(ratio * 100);
  const tone = ratio >= 1 ? "bg-warning" : ratio >= 0.8 ? "bg-warning/80" : "bg-blueprint";
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={budgetMinutes}
        aria-valuenow={Math.min(usedMinutes, budgetMinutes)}
        aria-valuetext={`${percent} %`}
        className={`overflow-hidden rounded-full bg-bg-tertiary ${compact ? "h-1.5" : "h-2"}`}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <p className={`num text-text-tertiary ${compact ? "text-[0.6875rem]" : "text-xs"}`}>
        {formatDuration(usedMinutes)} / {formatDuration(budgetMinutes)} h · {percent} %
      </p>
    </div>
  );
}
