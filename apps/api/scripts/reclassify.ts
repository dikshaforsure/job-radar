/**
 * Re-run the rule-based extraction on every stored job. Use after changing rules in
 * packages/shared. AI-structured jobs keep their AI fields (merged again with the new rules).
 */
import { eq, sql } from "drizzle-orm";
import { extractJobRules, isEntryLevel, isIndiaEligible, isTechRole, prettyCompanyName } from "@jobradar/shared";
import { db, pool } from "../src/db/client.js";
import { companies, jobs } from "../src/db/schema.js";

const names = new Map((await db.select({ id: companies.id, name: companies.name }).from(companies)).map((c) => [c.id, c.name]));
const rows = await db.select({ id: jobs.id, companyId: jobs.companyId, companyName: jobs.companyName, title: jobs.title, locationText: jobs.locationText, descriptionText: jobs.descriptionText, department: jobs.department, deadline: jobs.deadline, structuredBy: jobs.structuredBy }).from(jobs);
let n = 0;
for (const r of rows) {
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
  if (++n % 2000 === 0) console.log(n);
}
console.log(`reclassified ${n} jobs`);
await pool.end();
