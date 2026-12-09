import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      // Next.js resolves this marker package; in tests it is a no-op.
      "server-only": fileURLToPath(new URL("./tests/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    globalSetup: ["./tests/global-setup.ts"],
    setupFiles: ["./tests/setup.ts"],
    // Test files share one database, so they run one after another.
    fileParallelism: false,
    // A time zone that is neither UTC nor Berlin: code that silently uses the
    // machine's local time fails here instead of only on a server in UTC.
    env: { TZ: "America/New_York" },
    testTimeout: 20_000,
  },
});
