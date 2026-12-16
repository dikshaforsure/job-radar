/** Load the boards verified by the supply check into `companies`. Idempotent. */
import { readFileSync } from "node:fs";
import { db, pool } from "../src/db/client.js";
import { companies } from "../src/db/schema.js";
import { prettyCompanyName } from "@jobradar/shared";
import { sql } from "drizzle-orm";

const boards = JSON.parse(readFileSync(new URL("../src/seed/verified-boards.json", import.meta.url), "utf8")) as {
  ats: "greenhouse" | "lever" | "ashby";
  token: string;
  company: string;
}[];

const rows = boards.map((b) => ({ ats: b.ats, token: b.token, name: prettyCompanyName(b.company), addedBy: "seed" }));
if (rows.length) await db.insert(companies).values(rows).onConflictDoUpdate({ target: [companies.ats, companies.token], set: { name: sql`excluded.name` } });
console.log(`seeded ${rows.length} boards`);
await pool.end();
