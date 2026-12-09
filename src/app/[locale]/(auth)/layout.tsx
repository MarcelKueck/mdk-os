import type { ReactNode } from "react";
import { BrandMark } from "@/components/shell/BrandMark";
import { LocaleToggle } from "@/components/shell/LocaleToggle";

// Session-dependent: never prerendered.
export const dynamic = "force-dynamic";

/** Login, setup and two-factor screens: the one place the blueprint grid fills the page. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div aria-hidden="true" className="blueprint-grid blueprint-fade pointer-events-none absolute inset-0" />
      <header className="relative flex items-center justify-between px-5 py-5 sm:px-8">
        <BrandMark />
        <LocaleToggle />
      </header>
      <main id="main" className="relative flex flex-1 justify-center px-4 pb-16 pt-4 sm:items-center sm:pt-0">
        {children}
      </main>
    </div>
  );
}
