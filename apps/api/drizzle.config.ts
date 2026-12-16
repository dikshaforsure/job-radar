import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  // Only `generate` is used (it needs no connection); migrations run through scripts/migrate.ts.
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://localhost:5433/jobradar" },
});
