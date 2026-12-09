import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { forPostgresJs } from "./url";

/**
 * One Postgres connection pool per server process, from DATABASE_URL.
 * `prepare: false` keeps it compatible with transaction-mode poolers
 * (PgBouncer, Supabase, Neon), so no provider-specific setting is needed.
 */
export type Db = PostgresJsDatabase;

/** The database or an open transaction: service functions accept both. */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

const globalForDb = globalThis as unknown as { __mdkSql?: postgres.Sql };

function createSql(): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. See .env.example.");
  }
  return postgres(forPostgresJs(url), {
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    prepare: false,
    onnotice: () => {},
  });
}

let sqlClient: postgres.Sql | undefined;

function sql(): postgres.Sql {
  if (!sqlClient) {
    sqlClient = globalForDb.__mdkSql ?? createSql();
    // Reuse the pool across hot reloads in development.
    if (process.env.NODE_ENV !== "production") globalForDb.__mdkSql = sqlClient;
  }
  return sqlClient;
}

let dbInstance: Db | undefined;

function realDb(): Db {
  dbInstance ??= drizzle(sql());
  return dbInstance;
}

/**
 * A stand-in that creates the pool on first use. Modules can hold on to it at
 * import time (Better Auth's adapter does), so `next build` and imports in
 * tests never need DATABASE_URL. Methods are bound to the real instance; own
 * properties such as `$client` pass through unchanged.
 */
const lazyDb = new Proxy({} as Db, {
  get(_target, property) {
    const db = realDb();
    const value: unknown = Reflect.get(db, property, db);
    const isMethod = typeof value === "function" && !Object.prototype.hasOwnProperty.call(db, property);
    return isMethod ? (value as (...args: unknown[]) => unknown).bind(db) : value;
  },
  has: (_target, property) => Reflect.has(realDb(), property),
  getPrototypeOf: () => Object.getPrototypeOf(realDb()),
});

/** The app's database. Connects on the first query, so importing this never needs DATABASE_URL. */
export function getDb(): Db {
  return lazyDb;
}

/** Closes the pool. For scripts and tests. */
export async function closeDb(): Promise<void> {
  if (sqlClient) {
    await sqlClient.end({ timeout: 5 });
    sqlClient = undefined;
    dbInstance = undefined;
    globalForDb.__mdkSql = undefined;
  }
}
