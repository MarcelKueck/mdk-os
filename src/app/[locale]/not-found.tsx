import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/Button";

export default function LocaleNotFound() {
  const t = useTranslations("notFound");
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="mono-label text-accent">Error 404</p>
      <h1 className="text-3xl font-semibold text-balance">{t("title")}</h1>
      <p className="text-text-secondary">{t("body")}</p>
      <ButtonLink href="/time">{t("cta")}</ButtonLink>
    </main>
  );
}
