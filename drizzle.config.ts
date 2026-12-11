import { defineConfig } from "drizzle-kit";

// Used by `npm run db:generate` (schema -> SQL migrations in ./drizzle).
// Applying migrations to a hosted database is `npm run db:migrate` (scripts/migrate.ts).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
});
