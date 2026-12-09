import "server-only";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { cache } from "react";
import { redirect } from "@/i18n/navigation";
import { auth, type Session } from "./auth";

/** The current session, read once per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  return auth.api.getSession({ headers: await headers() });
});

/**
 * For every app page: a valid session with two-factor authentication set up.
 * Without a session it redirects to the login page; with a session but no
 * TOTP yet, to the two-factor setup.
 */
export async function requirePageSession(): Promise<Session> {
  const session = await getSession();
  const locale = await getLocale();
  if (!session) return redirect({ href: "/login", locale });
  if (!session.user.twoFactorEnabled) return redirect({ href: "/two-factor", locale });
  return session;
}

/** True when the request carries a fully authenticated session. */
export function isFullyAuthenticated(session: Session | null): session is Session {
  return Boolean(session?.user.twoFactorEnabled);
}
