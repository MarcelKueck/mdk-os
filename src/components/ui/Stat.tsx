import type { ReactNode } from "react";

/** A figure with its label, e.g. "Dieser Monat · 21:00 h". Numbers in mono. */
export function Stat({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[0.8125rem] text-text-tertiary">{label}</dt>
      <dd className="num text-xl font-medium tracking-tight">{value}</dd>
      {sub ? <dd className="text-xs text-text-tertiary">{sub}</dd> : null}
    </div>
  );
}
