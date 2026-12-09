import { and, eq, inArray, ne, or } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { ServiceError, type ServiceContext } from "@/lib/service";
import { projects } from "@/modules/crm/schema";
import { invoiceKits } from "./schema";

/**
 * How entry changes reach the invoice kits. The time service calls these
 * inside the transaction of every change, with the entry's old and new
 * project and date.
 *
 * Only schemas are imported here, so the time service can use this without
 * pulling in the month service.
 */
export type EntryRef = { projectId: string | null; localDate: string };

type KitPair = { clientId: string; period: string };

/** The (client, month) pairs the entries belong to. Entries without a project belong to no kit. */
async function kitPairs(tx: DbOrTx, refs: EntryRef[]): Promise<KitPair[]> {
  const projectIds = [...new Set(refs.map((r) => r.projectId).filter((id): id is string => Boolean(id)))];
  if (projectIds.length === 0) return [];
  const rows = await tx.select({ id: projects.id, clientId: projects.clientId }).from(projects).where(inArray(projects.id, projectIds));
  const clientOf = new Map(rows.map((r) => [r.id, r.clientId]));
  const pairs = new Map<string, KitPair>();
  for (const ref of refs) {
    const clientId = ref.projectId ? clientOf.get(ref.projectId) : undefined;
    if (!clientId) continue;
    const period = ref.localDate.slice(0, 7);
    pairs.set(`${clientId}:${period}`, { clientId, period });
  }
  return [...pairs.values()];
}

const matchesPairs = (pairs: KitPair[]) =>
  or(...pairs.map((p) => and(eq(invoiceKits.clientId, p.clientId), eq(invoiceKits.period, p.period))));

/**
 * A client's month is closed once its kit is invoiced: no entry may be added
 * to it or moved into it until the kit is unlocked again, so the tracked
 * hours always match the invoice.
 */
export async function assertKitsOpen(tx: DbOrTx, refs: EntryRef[]): Promise<void> {
  const pairs = await kitPairs(tx, refs);
  if (pairs.length === 0) return;
  const [invoiced] = await tx
    .select({ id: invoiceKits.id })
    .from(invoiceKits)
    .where(and(eq(invoiceKits.status, "invoiced"), matchesPairs(pairs)))
    .limit(1);
  if (invoiced) throw new ServiceError("LOCKED", "The month is invoiced for this client");
}

/**
 * When entries change after a kit was generated, the kit is marked stale:
 * its computed bricks follow the entries on their own, but its AI texts may
 * need a new look. Invoiced kits are left alone; their entries are locked.
 */
export async function markKitsStale(tx: DbOrTx, ctx: Pick<ServiceContext, "actor" | "now">, refs: EntryRef[]): Promise<void> {
  const pairs = await kitPairs(tx, refs);
  if (pairs.length === 0) return;
  const marked = await tx
    .update(invoiceKits)
    .set({ stale: true, status: "draft", updatedAt: ctx.now() })
    .where(and(ne(invoiceKits.status, "invoiced"), eq(invoiceKits.stale, false), matchesPairs(pairs)))
    .returning({ id: invoiceKits.id });
  for (const { id } of marked) {
    await writeAudit(tx, ctx.actor, { action: "mark_stale", entity: "invoice_kit", entityId: id });
  }
}
