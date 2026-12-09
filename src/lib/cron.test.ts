import { afterEach, describe, expect, it, vi } from "vitest";
import { handleCron } from "./cron";

const url = "http://localhost/api/cron/morning";
const withAuth = (value: string) => new Request(url, { headers: { authorization: value } });

describe("cron routes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuse to run when CRON_SECRET is not configured", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await handleCron("morning", withAuth("Bearer "))).status).toBe(503);
  });

  it("reject a missing or wrong secret", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    expect((await handleCron("morning", new Request(url))).status).toBe(401);
    expect((await handleCron("morning", withAuth("Bearer wrong"))).status).toBe(401);
    expect((await handleCron("morning", withAuth("s3cret-value"))).status).toBe(401);
  });

  it("run the slot's jobs with the right secret", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    const response = await handleCron("evening", withAuth("Bearer s3cret-value"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ slot: "evening", ok: true, results: [] });
  });
});
