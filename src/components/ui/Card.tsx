import type { ReactNode } from "react";

/** Card with the website's 16 px radius. */
export function Card({
  children,
  className = "",
  as: Tag = "section",
  id,
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "article";
  id?: string;
}) {
  return (
    <Tag id={id} className={`rounded-card border border-border bg-bg-secondary ${className}`}>
      {children}
    </Tag>
  );
}

export function CardHeader({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
      <h2 className="mono-label text-text-secondary">{title}</h2>
      {actions ? <div className="flex items-center gap-1">{actions}</div> : null}
    </div>
  );
}
