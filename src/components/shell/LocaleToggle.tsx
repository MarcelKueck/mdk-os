"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { saveInterfaceLanguageAction } from "@/lib/settings/actions";

/** Each language named in itself, as screen readers should announce it. */
const LANGUAGE_NAMES: Record<Locale, string> = { de: "Deutsch", en: "English" };

/**
 * DE / EN switch from the website. Keeps the current page, its parameters and
 * filters. Inside the app (`remember`) it also saves the choice as the
 * interface language, which the emails use.
 */
export function LocaleToggle({ className = "", remember = false }: { className?: string; remember?: boolean }) {
  const locale = useLocale();
  const t = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  function switchTo(next: Locale) {
    if (next === locale) return;
    const query = Object.fromEntries(searchParams.entries());
    startTransition(async () => {
      // Best effort: the switch itself works without it.
      if (remember) await saveInterfaceLanguageAction(next).catch(() => undefined);
      router.replace(
        // @ts-expect-error -- params always match the current pathname.
        { pathname, params, query },
        { locale: next },
      );
    });
  }

  return (
    <div
      role="group"
      aria-label={t("language")}
      className={`inline-flex items-center gap-0.5 rounded-full border border-border-strong p-0.5 font-mono text-[0.6875rem] font-medium ${className}`}
    >
      {routing.locales.map((l) => {
        const active = l === locale;
        return (
          <button
            key={l}
            type="button"
            disabled={isPending}
            onClick={() => switchTo(l)}
            aria-pressed={active}
            aria-label={LANGUAGE_NAMES[l]}
            lang={l}
            className={`rounded-full px-2.5 py-1 uppercase tracking-[0.08em] transition-colors ${
              active ? "bg-text-primary text-button-text" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}
