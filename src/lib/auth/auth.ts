import { createHash, timingSafeEqual } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { count } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as authSchema from "./schema";

/** Header the setup page sends with the one-time SETUP_TOKEN. */
export const SETUP_TOKEN_HEADER = "x-setup-token";

/** Error messages the auth hooks return; the UI translates them. */
export const AUTH_ERRORS = {
  signUpClosed: "SIGN_UP_CLOSED",
  setupTokenInvalid: "SETUP_TOKEN_INVALID",
  setupTokenMissing: "SETUP_TOKEN_NOT_CONFIGURED",
} as const;

export async function countUsers(): Promise<number> {
  const [row] = await getDb().select({ n: count() }).from(authSchema.user);
  return row?.n ?? 0;
}

function tokensMatch(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

const ipHeader = process.env.AUTH_IP_HEADER?.trim();

export const auth = betterAuth({
  appName: "MDK OS",
  // BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from the environment.
  database: drizzleAdapter(getDb(), { provider: "pg", schema: authSchema }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    autoSignIn: true,
  },
  session: {
    // Sessions live in the database. A session used at least once a day stays
    // valid; after 30 idle days the next login asks for password and code.
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    // Stored in Postgres so limits hold across serverless instances.
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      "/two-factor/*": { window: 60, max: 10 },
      "/change-password": { window: 60, max: 5 },
    },
  },
  advanced: {
    ...(ipHeader ? { ipAddress: { ipAddressHeaders: [ipHeader] } } : {}),
  },
  telemetry: { enabled: false },
  hooks: {
    // The single account is created once, on the setup page, with the
    // one-time SETUP_TOKEN. After that, sign-up is closed.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return;

      const expected = process.env.SETUP_TOKEN;
      if (expected) {
        const provided = ctx.headers?.get(SETUP_TOKEN_HEADER) ?? "";
        if (!tokensMatch(provided, expected)) {
          throw new APIError("FORBIDDEN", { message: AUTH_ERRORS.setupTokenInvalid });
        }
      } else if (process.env.NODE_ENV === "production") {
        throw new APIError("FORBIDDEN", { message: AUTH_ERRORS.setupTokenMissing });
      }

      if ((await countUsers()) > 0) {
        throw new APIError("FORBIDDEN", { message: AUTH_ERRORS.signUpClosed });
      }
    }),
  },
  databaseHooks: {
    user: {
      create: {
        // Second line of defence behind the hook above; a unique index on
        // auth_user is the third.
        before: async () => {
          if ((await countUsers()) > 0) {
            throw new APIError("FORBIDDEN", { message: AUTH_ERRORS.signUpClosed });
          }
        },
      },
    },
  },
  plugins: [
    twoFactor({
      issuer: "MDK OS",
      backupCodeOptions: { storeBackupCodes: "encrypted" },
    }),
    // Must stay last: lets server actions set auth cookies.
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
