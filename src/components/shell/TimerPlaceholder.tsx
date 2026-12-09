import { Play } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Phase 0: the timer bar's place in the layout, without function yet.
 * Phase 1 replaces it with the real timer.
 */
export function TimerBarPlaceholder() {
  const t = useTranslations("timer");
  return (
    <div
      role="region"
      aria-label={t("label")}
      className="sticky top-0 z-30 border-b border-border bg-bg-primary/85 backdrop-blur-md"
    >
      <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8" title={t("comingSoon")}>
        <input
          disabled
          aria-label={t("descriptionPlaceholder")}
          placeholder={t("descriptionPlaceholder")}
          className="inline-field min-w-0 flex-1"
        />
        <span className="hidden text-sm text-text-tertiary sm:inline">{t("noProject")}</span>
        <span className="num text-sm text-text-tertiary">0:00:00</span>
        <button
          type="button"
          disabled
          className="hidden h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[0.8125rem] font-semibold text-white opacity-50 md:inline-flex"
        >
          <Play size={14} aria-hidden="true" />
          {t("start")}
        </button>
      </div>
    </div>
  );
}

export function TimerFabPlaceholder() {
  const t = useTranslations("timer");
  return (
    <button
      type="button"
      disabled
      aria-label={t("start")}
      title={t("comingSoon")}
      className="-mt-6 flex h-16 w-16 items-center justify-center rounded-full bg-accent text-white opacity-50 shadow-lg shadow-black/40"
    >
      <Play size={26} aria-hidden="true" />
    </button>
  );
}
