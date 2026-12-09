"use client";

import { useTranslations } from "next-intl";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { Link, usePathname } from "@/i18n/navigation";
import { navigation } from "@/lib/modules";
import { BrandMark } from "./BrandMark";
import { LocaleToggle } from "./LocaleToggle";
import { isActivePath } from "./nav-utils";

/** Slim desktop sidebar, built from the module registry. */
export function Sidebar({ userName, loginPath }: { userName: string; loginPath: string }) {
  const t = useTranslations("nav");
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col border-r border-border bg-bg-secondary/60 md:flex">
      <div className="flex h-14 items-center border-b border-border px-5">
        <Link href="/time" aria-label={t("home")}>
          <BrandMark />
        </Link>
      </div>
      <nav aria-label={t("primary")} className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="flex flex-col gap-0.5">
          {navigation.map((item) => {
            const active = isActivePath(pathname, item.href);
            const Icon = item.icon;
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                    active
                      ? "bg-bg-elevated font-medium text-text-primary"
                      : "text-text-secondary hover:bg-bg-tertiary hover:text-text-primary"
                  }`}
                >
                  <Icon size={17} aria-hidden="true" />
                  {t(item.id)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="flex flex-col gap-3 border-t border-border p-4">
        <p className="truncate text-xs text-text-tertiary">{userName}</p>
        <div className="flex items-center justify-between">
          <LocaleToggle remember />
          <SignOutButton iconOnly loginPath={loginPath} className="h-8 w-8 justify-center rounded-full hover:bg-bg-elevated" />
        </div>
      </div>
    </aside>
  );
}
