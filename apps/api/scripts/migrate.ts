/** Apply Drizzle migrations from ./drizzle. Safe to run on every deploy. */
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "../src/db/client.js";

await pool.query("create extension if not exists pg_trgm");
await migrate(db, { migrationsFolder: new URL("../drizzle", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1") });
console.log("migrations applied");
await pool.end();
