import { getSessionCookie } from "better-auth/cookies";
import { hasLocale } from "next-intl";
import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";
import { type AppPathname, publicPathnames, routing } from "@/i18n/routing";

const intlMiddleware = createMiddleware(routing);

function localizedPath(pathname: AppPathname, locale: (typeof routing.locales)[number]): string {
  const def = routing.pathnames[pathname];
  const path = typeof def === "string" ? def : def[locale];
  return `/${locale}${path === "/" ? "" : path}`;
}

/** Localised paths that render without a session, e.g. /de/anmelden and /en/login. */
const publicPaths = new Set(
  routing.locales.flatMap((locale) => publicPathnames.map((p) => localizedPath(p, locale))),
);

/**
 * Locale routing plus an optimistic login redirect: without a session cookie,
 * app pages redirect to the login page right away. This only checks that a
 * cookie exists; every page and server action validates the session itself.
 */
export default function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const locale = pathname.split("/")[1];
  const normalized = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;

  if (hasLocale(routing.locales, locale) && !publicPaths.has(normalized)) {
    if (!getSessionCookie(request)) {
      const url = new URL(localizedPath("/login", locale), request.url);
      if (normalized !== `/${locale}`) url.searchParams.set("next", `${pathname}${search}`);
      return NextResponse.redirect(url);
    }
  }
  return intlMiddleware(request);
}

export const config = {
  // Everything except API routes, Next internals and files with an extension.
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
