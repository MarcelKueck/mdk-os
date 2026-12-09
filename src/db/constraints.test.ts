import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { testDb, truncateAll } from "@tests/db";
import { user } from "@/lib/auth/schema";
import { isForeignKeyViolation } from "@/lib/service";
import { textTemplates } from "@/lib/templates/schema";
import { clients, contacts, projects } from "@/modules/crm/schema";
import { timeEntries } from "@/modules/time/schema";

/**
 * The rules the database itself enforces, so no code path (a second browser
 * tab, a script, a bug) can break them.
 */

/** Runs the query and returns the name of the constraint it violated. */
async function violatedConstraint(query: PromiseLike<unknown>): Promise<string | undefined> {
  try {
    await query;
  } catch (error) {
    let current: unknown = error;
    for (let depth = 0; depth < 4 && current; depth++) {
      const name = (current as { constraint_name?: string }).constraint_name;
      if (name) return name;
      current = (current as { cause?: unknown }).cause;
    }
    throw error;
  }
  return undefined;
}

async function createClient(name = "4motionsports GmbH") {
  const [row] = await testDb().insert(clients).values({ name }).returning();
  return row!;
}

beforeEach(truncateAll);

describe("time entries", () => {
  const running = (startedAt: string) => ({ startedAt: new Date(startedAt), localDate: startedAt.slice(0, 10) });

  it("allow only one running timer", async () => {
    await testDb().insert(timeEntries).values(running("2026-12-09T08:00:00Z"));
    expect(await violatedConstraint(testDb().insert(timeEntries).values(running("2026-12-09T09:00:00Z")))).toBe(
      "time_entries_single_running",
    );
  });

  it("allow a new timer once the running one is stopped", async () => {
    const [first] = await testDb().insert(timeEntries).values(running("2026-12-09T08:00:00Z")).returning();
    await testDb()
      .update(timeEntries)
      .set({ endedAt: new Date("2026-12-09T09:00:00Z"), durationMinutes: 60 })
      .where(eq(timeEntries.id, first!.id));
    expect(await violatedConstraint(testDb().insert(timeEntries).values(running("2026-12-09T09:05:00Z")))).toBe(
      undefined,
    );
  });

  it("accept duration-only entries and reject entries without any time", async () => {
    const db = testDb();
    expect(await violatedConstraint(db.insert(timeEntries).values({ durationMinutes: 90, localDate: "2026-12-09" }))).toBe(
      undefined,
    );
    expect(await violatedConstraint(db.insert(timeEntries).values({ localDate: "2026-12-09" }))).toBe(
      "time_entries_shape",
    );
  });

  it("reject an end before the start and negative durations", async () => {
    const db = testDb();
    const startedAt = new Date("2026-12-09T10:00:00Z");
    expect(
      await violatedConstraint(
        db.insert(timeEntries).values({
          startedAt,
          endedAt: new Date("2026-12-09T09:00:00Z"),
          durationMinutes: 60,
          localDate: "2026-12-09",
        }),
      ),
    ).toBe("time_entries_shape");
    expect(
      await violatedConstraint(db.insert(timeEntries).values({ durationMinutes: -5, localDate: "2026-12-09" })),
    ).toBe("time_entries_duration_non_negative");
  });

  it("keep projects that have entries", async () => {
    const client = await createClient();
    const [project] = await testDb().insert(projects).values({ clientId: client.id, name: "Chatbot" }).returning();
    await testDb().insert(timeEntries).values({ projectId: project!.id, durationMinutes: 30, localDate: "2026-12-09" });
    await expect(testDb().delete(projects).where(eq(projects.id, project!.id))).rejects.toSatisfy(
      isForeignKeyViolation,
    );
  });
});

describe("clients and contacts", () => {
  it("treat client names case-insensitively as unique", async () => {
    await createClient("Kürschners Politikdatenbank");
    expect(await violatedConstraint(testDb().insert(clients).values({ name: "kürschners politikdatenbank" }))).toBe(
      "clients_name_unique",
    );
  });

  it("allow one billing contact per client", async () => {
    const client = await createClient();
    const contact = (name: string) => ({ clientId: client.id, name, isBillingContact: true });
    await testDb().insert(contacts).values(contact("Lucas Brunner"));
    expect(await violatedConstraint(testDb().insert(contacts).values(contact("Second Person")))).toBe(
      "contacts_one_billing_contact",
    );
  });
});

describe("text templates", () => {
  it("allow one global template per key and language", async () => {
    const template = { key: "invoice.closing", language: "de" as const, body: "Vielen Dank." };
    await testDb().insert(textTemplates).values(template);
    expect(await violatedConstraint(testDb().insert(textTemplates).values(template))).toBe(
      "text_templates_scope_unique",
    );
  });

  it("belong to a client or a project, not both", async () => {
    const client = await createClient();
    const [project] = await testDb().insert(projects).values({ clientId: client.id, name: "Chatbot" }).returning();
    expect(
      await violatedConstraint(
        testDb()
          .insert(textTemplates)
          .values({ key: "invoice.closing", language: "en", body: "Thanks.", clientId: client.id, projectId: project!.id }),
      ),
    ).toBe("text_templates_single_scope");
  });
});

describe("account", () => {
  it("allows exactly one user", async () => {
    const account = (id: string) => ({ id, name: "Owner", email: `${id}@example.com` });
    await testDb().insert(user).values(account("first"));
    expect(await violatedConstraint(testDb().insert(user).values(account("second")))).toBe("auth_user_single_account");
  });
});
