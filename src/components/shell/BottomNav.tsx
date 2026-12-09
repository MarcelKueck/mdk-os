"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { navigation } from "@/lib/modules";
import { isActivePath } from "./nav-utils";

/**
 * Phone navigation at the bottom of the screen, built from the module
 * registry, with the large start and stop button in the middle.
 */
export function BottomNav({ center }: { center: ReactNode }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const half = Math.ceil(navigation.length / 2);
  const left = navigation.slice(0, half);
  const right = navigation.slice(half);

  const item = (entry: (typeof navigation)[number]) => {
    const active = isActivePath(pathname, entry.href);
    const Icon = entry.icon;
    return (
      <li key={entry.id} className="flex-1">
        <Link
          href={entry.href}
          aria-current={active ? "page" : undefined}
          className={`flex flex-col items-center gap-1 py-2 text-[0.6875rem] font-medium transition-colors ${
            active ? "text-text-primary" : "text-text-tertiary hover:text-text-secondary"
          }`}
        >
          <Icon size={20} aria-hidden="true" />
          {t(entry.id)}
        </Link>
      </li>
    );
  };

  return (
    <nav
      aria-label={t("primary")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg-primary/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="flex items-end px-2">
        {left.map(item)}
        <li className="flex shrink-0 justify-center px-2 pb-2">{center}</li>
        {right.map(item)}
      </ul>
    </nav>
  );
}
