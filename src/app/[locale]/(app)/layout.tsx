import type { ReactNode } from "react";
import { BottomNav } from "@/components/shell/BottomNav";
import { Sidebar } from "@/components/shell/Sidebar";
import { TimerBarPlaceholder, TimerFabPlaceholder } from "@/components/shell/TimerPlaceholder";
import { getPathname } from "@/i18n/navigation";
import { localeFrom } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";

// Session-dependent: never prerendered.
export const dynamic = "force-dynamic";

/** The logged-in frame: sidebar on desktop, timer bar on top, bottom navigation on phones. */
export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = await localeFrom(params);
  const session = await requirePageSession();
  const loginPath = getPathname({ locale, href: "/login" });

  return (
    <div className="flex min-h-dvh">
      <Sidebar userName={session.user.name} loginPath={loginPath} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TimerBarPlaceholder />
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 sm:px-6 md:pb-12 lg:px-8">
          {children}
        </main>
      </div>
      <BottomNav center={<TimerFabPlaceholder />} />
    </div>
  );
}
