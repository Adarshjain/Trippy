/**
 * Applies ./drizzle migrations to the Postgres in DATABASE_URL.
 * Run with `npm run db:migrate` (locally, or as part of the deploy build).
 * The embedded local database (no DATABASE_URL) migrates itself on boot and does not need this.
 */
import path from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("DATABASE_URL is not set: using the embedded local database, nothing to migrate.");
    return;
  }
  const client = postgres(url, { max: 1, prepare: false });
  await migrate(drizzle(client), { migrationsFolder: path.join(import.meta.dirname, "..", "drizzle") });
  await client.end();
  console.log("Migrations applied.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
