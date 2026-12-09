import type { ReactNode } from "react";

/** Empty states are one of two places the blueprint grid appears (the other is login). */
export function EmptyState({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-card border border-dashed border-border-strong bg-bg-secondary">
      <div aria-hidden="true" className="blueprint-grid blueprint-fade absolute inset-0" />
      <div className="relative flex flex-col items-center gap-3 px-6 py-14 text-center">
        {icon ? <span className="text-text-tertiary">{icon}</span> : null}
        <p className="text-base font-semibold">{title}</p>
        {body ? <div className="max-w-md text-sm text-text-secondary">{body}</div> : null}
        {action ? <div className="pt-2">{action}</div> : null}
      </div>
    </div>
  );
}
