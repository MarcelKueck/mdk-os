import { redirect } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";

/** The app opens on the time screen. */
export default async function AppHome({ params }: LocaleParams) {
  const locale = await localeFrom(params);
  return redirect({ href: "/time", locale });
}
