import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { DbOrTx } from "@/db/client";
import { LANGUAGES, type Language } from "@/lib/languages";
import { writeAudit } from "@/lib/audit";
import { isForeignKeyViolation, isUniqueViolation, ServiceError, type ServiceContext } from "@/lib/service";
import { DEFAULT_TEMPLATES, TEMPLATE_KEYS, type ResolvedTemplates, type TemplateKey } from "./defaults";
import { textTemplates, type TextTemplate } from "./schema";

export { DEFAULT_TEMPLATES, PLACEHOLDERS, renderTemplate, TEMPLATE_KEYS, TEMPLATE_PLACEHOLDERS } from "./defaults";
export type { Placeholder, ResolvedTemplates, TemplateKey } from "./defaults";

/**
 * Fixed invoice texts. The global text is a row without client and project,
 * or the default from the plan when there is no row. A client's or a
 * project's row overrides it. Every change writes an audit_log row.
 */

export type TemplateScope = { clientId?: string | null; projectId?: string | null };

const scopeInput = z
  .object({
    clientId: z.uuid().nullish(),
    projectId: z.uuid().nullish(),
  })
  .refine((s) => !(s.clientId && s.projectId), { message: "invalid", path: ["projectId"] });

export const templateInput = z.object({
  key: z.enum(TEMPLATE_KEYS),
  language: z.enum(LANGUAGES),
  body: z.string().trim().min(1).max(5000),
  clientId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
});
export type TemplateInput = z.input<typeof templateInput>;

export const templateRef = z.object({
  key: z.enum(TEMPLATE_KEYS),
  language: z.enum(LANGUAGES),
  clientId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
});
export type TemplateRef = z.input<typeof templateRef>;

/** All stored rows, for the editor. */
export async function listTemplateRows(db: DbOrTx): Promise<TextTemplate[]> {
  return db.select().from(textTemplates);
}

/**
 * The texts that apply to a kit: a project's override first (in the order
 * the projects are given), then the client's, then the global text, then the
 * default.
 */
export async function resolveTemplates(
  db: DbOrTx,
  { clientId, projectIds = [] }: { clientId?: string | null; projectIds?: string[] } = {},
): Promise<ResolvedTemplates> {
  const scopes = [isNullScope()];
  if (clientId) scopes.push(eq(textTemplates.clientId, clientId));
  if (projectIds.length > 0) scopes.push(inArray(textTemplates.projectId, projectIds));
  const rows = await db.select().from(textTemplates).where(or(...scopes));

  const rank = (row: TextTemplate): number => {
    if (row.projectId) return projectIds.indexOf(row.projectId);
    if (row.clientId) return projectIds.length;
    return projectIds.length + 1;
  };
  const best = new Map<string, TextTemplate>();
  for (const row of rows) {
    const id = `${row.key}:${row.language}`;
    const current = best.get(id);
    if (!current || rank(row) < rank(current)) best.set(id, row);
  }

  const resolved = {} as ResolvedTemplates;
  for (const key of TEMPLATE_KEYS) {
    resolved[key] = {
      de: best.get(`${key}:de`)?.body ?? DEFAULT_TEMPLATES[key].de,
      en: best.get(`${key}:en`)?.body ?? DEFAULT_TEMPLATES[key].en,
    };
  }
  return resolved;
}

function isNullScope() {
  return and(isNull(textTemplates.clientId), isNull(textTemplates.projectId))!;
}

function scopeWhere(key: TemplateKey, language: Language, scope: TemplateScope) {
  return and(
    eq(textTemplates.key, key),
    eq(textTemplates.language, language),
    sql`${textTemplates.clientId} is not distinct from ${scope.clientId ?? null}::uuid`,
    sql`${textTemplates.projectId} is not distinct from ${scope.projectId ?? null}::uuid`,
  );
}

function auditId(key: TemplateKey, language: Language, scope: TemplateScope): string {
  const where = scope.projectId ? `project:${scope.projectId}` : scope.clientId ? `client:${scope.clientId}` : "global";
  return `${key}:${language}:${where}`;
}

/** Stores a text for a scope: global, one client or one project. */
export async function saveTemplate(ctx: ServiceContext, input: TemplateInput): Promise<TextTemplate> {
  const data = templateInput.parse(input);
  const scope = scopeInput.parse({ clientId: data.clientId, projectId: data.projectId });
  const now = ctx.now();
  try {
    return await ctx.db.transaction(async (tx) => {
      const [existing] = await tx.select().from(textTemplates).where(scopeWhere(data.key, data.language, scope)).for("update");
      let row: TextTemplate;
      if (existing) {
        if (existing.body === data.body) return existing;
        [row] = (await tx
          .update(textTemplates)
          .set({ body: data.body, updatedAt: now })
          .where(eq(textTemplates.id, existing.id))
          .returning()) as [TextTemplate];
      } else {
        [row] = (await tx
          .insert(textTemplates)
          .values({
            key: data.key,
            language: data.language,
            body: data.body,
            clientId: scope.clientId ?? null,
            projectId: scope.projectId ?? null,
            createdAt: now,
            updatedAt: now,
          })
          .returning()) as [TextTemplate];
      }
      await writeAudit(tx, ctx.actor, {
        action: existing ? "update" : "create",
        entity: "text_template",
        entityId: auditId(data.key, data.language, scope),
        payload: { before: existing?.body ?? null, after: data.body },
      });
      return row;
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw new ServiceError("NOT_FOUND", "Client or project not found");
    if (isUniqueViolation(error, "text_templates_scope_unique")) throw new ServiceError("CONFLICT", "Saved at the same time");
    throw error;
  }
}

/** Removes a stored text, so the next broader text (or the default) applies again. */
export async function resetTemplate(ctx: ServiceContext, ref: TemplateRef): Promise<void> {
  const data = templateRef.parse(ref);
  const scope = scopeInput.parse({ clientId: data.clientId, projectId: data.projectId });
  await ctx.db.transaction(async (tx) => {
    const [existing] = await tx.select().from(textTemplates).where(scopeWhere(data.key, data.language, scope)).for("update");
    if (!existing) return;
    await tx.delete(textTemplates).where(eq(textTemplates.id, existing.id));
    await writeAudit(tx, ctx.actor, {
      action: "delete",
      entity: "text_template",
      entityId: auditId(data.key, data.language, scope),
      payload: { before: existing.body },
    });
  });
}
