import "server-only";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/**
 * The only file that knows which Postgres we talk to.
 *
 * - DATABASE_URL set  -> any hosted or local Postgres (Neon, Supabase, Railway, RDS, Docker...)
 *                        through the plain `postgres` wire-protocol driver. Nothing vendor-specific.
 * - DATABASE_URL unset -> PGlite, an embedded Postgres stored in ./data/pglite. Zero setup for local dev.
 *
 * Everything else imports `getDb()` and the Drizzle schema, so switching providers is a
 * connection-string change.
 */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export { schema };

const MIGRATIONS = path.join(process.cwd(), "drizzle");

type Holder = { db?: Promise<DB> };
const holder = globalThis as unknown as { __trippyDb?: Holder };
holder.__trippyDb ??= {};

async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    // `prepare: false` keeps us compatible with transaction-mode poolers (PgBouncer, Neon/Supabase poolers).
    const client = postgres(url, { prepare: false, max: Number(process.env.DATABASE_POOL_MAX ?? 5) });
    return drizzle(client, { schema }) as unknown as DB;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const fs = await import("node:fs");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), "data", "pglite");
  if (dir !== "memory://") fs.mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  // Embedded database: apply migrations on boot so `npm run dev` just works.
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as DB;
}

export function getDb(): Promise<DB> {
  const h = holder.__trippyDb!;
  h.db ??= connect().catch((err) => {
    h.db = undefined;
    throw err;
  });
  return h.db;
}
