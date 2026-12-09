/** Better Auth error codes (and our hook messages) that have a translation in auth.errors. */
const KNOWN = [
  "INVALID_EMAIL_OR_PASSWORD",
  "INVALID_PASSWORD",
  "PASSWORD_TOO_SHORT",
  "INVALID_CODE",
  "INVALID_BACKUP_CODE",
  "ACCOUNT_TEMPORARILY_LOCKED",
  "TOO_MANY_REQUESTS",
  "SIGN_UP_CLOSED",
  "SETUP_TOKEN_INVALID",
  "SETUP_TOKEN_NOT_CONFIGURED",
] as const;

export type AuthErrorKey = (typeof KNOWN)[number] | "PASSWORDS_DIFFER" | "generic";

type ClientError = { code?: string; message?: string; status?: number } | null | undefined;

export function authErrorKey(error: ClientError): AuthErrorKey {
  if (!error) return "generic";
  for (const candidate of [error.code, error.message]) {
    if (candidate && (KNOWN as readonly string[]).includes(candidate)) {
      return candidate as AuthErrorKey;
    }
  }
  if (error.status === 429) return "TOO_MANY_REQUESTS";
  return "generic";
}

const SAME_ORIGIN = "http://mdk-os.invalid";

/**
 * Only same-site paths are accepted as a post-login target. Parsing with the
 * URL parser browsers use catches tricks like "//host", "/\host" and tabs or
 * line breaks that browsers strip ("/\t/host").
 */
export function safeNextPath(value: string | string[] | undefined, fallback: string): string {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !v.startsWith("/")) return fallback;
  try {
    const url = new URL(v, SAME_ORIGIN);
    if (url.origin !== SAME_ORIGIN) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
