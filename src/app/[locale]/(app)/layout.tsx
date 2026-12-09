import type { ReactNode } from "react";
import { BottomNav } from "@/components/shell/BottomNav";
import { Sidebar } from "@/components/shell/Sidebar";
import { WeekStartProvider } from "@/components/ui/Calendar";
import { ToastProvider } from "@/components/ui/Toast";
import { getDb } from "@/db/client";
import { getPathname } from "@/i18n/navigation";
import { localeFrom } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { TimerBar, TimerFab } from "@/modules/time/components/TimerBar";
import { TimerProvider } from "@/modules/time/components/TimerProvider";
import { getTimerState } from "@/modules/time/service";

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
  const [timer, weekStartsOn, forgottenAfterHours] = await Promise.all([
    getTimerState(getDb()),
    getSetting(getDb(), "timer.weekStartsOn"),
    getSetting(getDb(), "timer.forgottenAfterHours"),
  ]);

  return (
    <ToastProvider>
      <WeekStartProvider weekStartsOn={weekStartsOn}>
        <TimerProvider initial={timer} forgottenAfterHours={forgottenAfterHours}>
          <div className="flex min-h-dvh">
            <Sidebar userName={session.user.name} loginPath={loginPath} />
            <div className="flex min-w-0 flex-1 flex-col">
              <TimerBar />
              <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 sm:px-6 md:pb-12 lg:px-8">
                {children}
              </main>
            </div>
            <BottomNav center={<TimerFab />} />
          </div>
        </TimerProvider>
      </WeekStartProvider>
    </ToastProvider>
  );
}
