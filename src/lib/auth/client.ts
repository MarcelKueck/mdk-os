"use client";

import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Browser client for the login, setup and account screens. Same origin as the app. */
export const authClient = createAuthClient({
  plugins: [twoFactorClient()],
});
