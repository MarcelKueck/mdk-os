import { beforeEach, describe, expect, it } from "vitest";
import { auditRows, movableClock, testContext, truncateAll } from "@tests/db";
import type { MailMessage, Mailer } from "@/lib/mailer";
import { isServiceError } from "@/lib/service";
import { updateSetting } from "@/lib/settings";
import { createClient, createProject } from "@/modules/crm/service";
import { warnForgottenTimer } from "./forgotten";
import { startTimer, stopTimer } from "./service";

beforeEach(truncateAll);

const BASE_URL = "https://app.example.com";

function fakeMailer({ fail = false }: { fail?: boolean } = {}) {
  const sent: MailMessage[] = [];
  const mailer: Mailer = {
    transport: "smtp",
    from: "os@example.com",
    async send(message) {
      if (fail) throw new Error("connection refused");
      sent.push(message);
    },
  };
  return { mailer, sent };
}

describe("forgotten-timer warning", () => {
  it("warns once per timer after the limit from the settings", async () => {
    const clock = movableClock(new Date("2026-12-07T08:00:00Z"));
    const ctx = testContext(clock.now);
    const { mailer, sent } = fakeMailer();
    const deps = { mailer, baseUrl: BASE_URL };
    expect(await warnForgottenTimer(ctx, deps)).toEqual({ status: "no_timer" });

    const client = await createClient(ctx, { name: "Kürschners", invoiceLanguage: "de", taxCase: "domestic", color: "#5b7bd5" });
    const project = await createProject(ctx, { clientId: client.id, name: "Pilot", status: "active", billableDefault: true });
    const entry = await startTimer(ctx, { projectId: project.id, description: "Workshop <vorbereiten>" });

    clock.advanceMinutes(9 * 60 + 59);
    expect(await warnForgottenTimer(ctx, deps)).toEqual({ status: "below_limit", entryId: entry.id });

    clock.advanceMinutes(2 * 60 + 1);
    expect(await warnForgottenTimer(ctx, deps)).toEqual({ status: "warned", entryId: entry.id });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe("Der Timer läuft seit 12 Stunden");
    expect(sent[0]!.to).toBe("marcel@marcelkueck.dev");
    expect(sent[0]!.text).toContain("Der Timer läuft seit Montag, 7. Dezember 2026 um 09:00, also seit 12 Stunden.");
    expect(sent[0]!.text).toContain("Eintrag: Workshop <vorbereiten>");
    expect(sent[0]!.text).toContain("Projekt: Kürschners · Pilot");
    expect(sent[0]!.text).toContain(`Zum Timer: ${BASE_URL}/de/zeiten`);
    expect(sent[0]!.html).toContain("Workshop &lt;vorbereiten&gt;");
    expect((await auditRows()).filter((r) => r.action === "warn_forgotten")).toEqual([
      expect.objectContaining({ entity: "time_entry", entityId: entry.id }),
    ]);

    // The evening run and the next morning stay quiet for the same timer.
    clock.advanceMinutes(10 * 60);
    expect(await warnForgottenTimer(ctx, deps)).toEqual({ status: "already_warned", entryId: entry.id });
    expect(sent).toHaveLength(1);

    // A new timer gets its own warning, after the limit from the settings.
    await stopTimer(ctx);
    await updateSetting(ctx, "timer.forgottenAfterHours", 1);
    await updateSetting(ctx, "language.interface", "en");
    const next = await startTimer(ctx, {});
    clock.advanceMinutes(61);
    expect(await warnForgottenTimer(ctx, deps)).toEqual({ status: "warned", entryId: next.id });
    expect(sent[1]!.subject).toBe("The timer has been running for an hour");
    expect(sent[1]!.text).toContain("Entry: no description");
    expect(sent[1]!.text).toContain(`Open the timer: ${BASE_URL}/en/time`);
  });

  it("stays quiet without email and reports a failed delivery", async () => {
    const clock = movableClock(new Date("2026-12-07T08:00:00Z"));
    const ctx = testContext(clock.now);
    const entry = await startTimer(ctx, {});
    clock.advanceMinutes(11 * 60);
    expect(await warnForgottenTimer(ctx, { mailer: null, baseUrl: BASE_URL })).toEqual({ status: "mail_not_configured", entryId: entry.id });

    const error = await warnForgottenTimer(ctx, { mailer: fakeMailer({ fail: true }).mailer, baseUrl: BASE_URL }).catch((e: unknown) => e);
    expect(isServiceError(error) && error.code).toBe("MAIL_FAILED");
    // Not marked as warned, so the next run tries again.
    const { mailer, sent } = fakeMailer();
    expect(await warnForgottenTimer(ctx, { mailer, baseUrl: BASE_URL })).toEqual({ status: "warned", entryId: entry.id });
    expect(sent).toHaveLength(1);
  });
});
