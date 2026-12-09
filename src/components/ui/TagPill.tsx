import type { ReactNode } from "react";

type Tone = "default" | "warning" | "success" | "info";

const tones: Record<Tone, string> = {
  default: "border-border text-text-secondary",
  warning: "border-warning/40 text-warning",
  success: "border-success/40 text-success",
  info: "border-blueprint/40 text-blueprint",
};

/** Small mono tag from the website, with tones for status flags. */
export function TagPill({
  children,
  tone = "default",
  title,
  className = "",
}: {
  children: ReactNode;
  tone?: Tone;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-md border bg-bg-primary/40 px-2 py-0.5 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.06em] ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
