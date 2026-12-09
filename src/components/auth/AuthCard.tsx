import type { ReactNode } from "react";
import { SectionLabel } from "@/components/ui/SectionLabel";

export function AuthCard({
  label,
  title,
  intro,
  children,
  wide = false,
}: {
  label: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`mx-auto w-full ${wide ? "max-w-[40rem]" : "max-w-[26rem]"} rounded-card border border-border bg-bg-secondary/95 p-6 shadow-2xl shadow-black/30 backdrop-blur-sm sm:p-8`}
    >
      <SectionLabel className="mb-4">{label}</SectionLabel>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {intro ? <p className="mt-2 text-text-secondary">{intro}</p> : null}
      <div className="mt-6">{children}</div>
    </div>
  );
}
