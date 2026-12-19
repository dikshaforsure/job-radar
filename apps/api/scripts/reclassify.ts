/**
 * Re-run the rule-based extraction on every stored job. Use after changing rules in
 * packages/shared. AI-structured jobs keep their AI fields (merged again with the new rules).
 */
import { asc, eq, gt, sql } from "drizzle-orm";
import { extractJobRules, isEntryLevel, isIndiaEligible, isTechRole, prettyCompanyName } from "@jobradar/shared";
import { db, pool } from "../src/db/client.js";
import { companies, jobs } from "../src/db/schema.js";

const names = new Map((await db.select({ id: companies.id, name: companies.name }).from(companies)).map((c) => [c.id, c.name]));
const PAGE = 200;
const page = (after: string | null) => db.select({ id: jobs.id, companyId: jobs.companyId, companyName: jobs.companyName, title: jobs.title, locationText: jobs.locationText, descriptionText: jobs.descriptionText, department: jobs.department, deadline: jobs.deadline, structuredBy: jobs.structuredBy }).from(jobs).where(after ? gt(jobs.id, after) : undefined).orderBy(asc(jobs.id)).limit(PAGE);
type Row = Awaited<ReturnType<typeof page>>[number];

async function reclassify(r: Row) {
  const s = extractJobRules({ title: r.title, locationText: r.locationText, descriptionText: r.descriptionText });
  if (r.deadline && !s.deadline) s.deadline = r.deadline;
  await db
    .update(jobs)
    .set({
      ...(r.structuredBy === "rules" ? { structured: s } : {}),
      companyName: prettyCompanyName((r.companyId && names.get(r.companyId)) || r.companyName),
      isIndia: isIndiaEligible(s.locations, s.requiresForeignWorkAuth),
      isTech: isTechRole(r.title, r.department),
      isEntry: isEntryLevel(s),
      // Forces AI re-extraction on the next ingest for jobs that are now in scope.
      structuredHash: r.structuredBy === "rules" ? null : sql`${jobs.structuredHash}`,
    })
    .where(eq(jobs.id, r.id));
}

// Read in pages: descriptions are large, and this also runs inside a 256 MB container.
let n = 0;
for (let rows = await page(null); rows.length; rows = await page(rows[rows.length - 1]!.id)) {
  for (let i = 0; i < rows.length; i += 3) await Promise.all(rows.slice(i, i + 3).map(reclassify));
  n += rows.length;
  if (n % 2000 === 0) console.log(n);
}
console.log(`reclassified ${n} jobs`);
await pool.end();
