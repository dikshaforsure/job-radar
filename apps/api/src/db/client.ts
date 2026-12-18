import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../config.js";
import * as schema from "./schema.js";

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
  // Fail fast instead of piling up requests when the DB is unhappy.
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000,
});

export const db = drizzle(pool, { schema });
export type Db = typeof db;
export { schema };
