import { defineRouting } from "next-intl/routing";
import { modulePathnames } from "@/lib/modules";

/**
 * German is the default language. Route names are localised like on the
 * website: /de/zeiten and /en/time. Module routes come from the registry in
 * src/lib/modules.ts; the routes below belong to the app frame itself.
 */
export const routing = defineRouting({
  locales: ["de", "en"],
  defaultLocale: "de",
  localePrefix: "always",
  // Remember an explicit language switch for a year, so the PWA start URL "/"
  // opens in the chosen language.
  localeCookie: { maxAge: 60 * 60 * 24 * 365 },
  pathnames: {
    "/": "/",
    "/login": { de: "/anmelden", en: "/login" },
    "/setup": { de: "/einrichten", en: "/setup" },
    "/two-factor": { de: "/zwei-faktor", en: "/two-factor" },
    ...modulePathnames,
  },
});

export type Locale = (typeof routing.locales)[number];
export type AppPathname = keyof typeof routing.pathnames;

/** Routes that render without a session. Everything else requires login. */
export const publicPathnames = ["/login", "/setup"] as const satisfies readonly AppPathname[];
