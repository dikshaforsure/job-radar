import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Migrate the test DB, wipe it, and add one tracked company with one fresh India new-grad job. */
export default async function seed() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !/_test\b/.test(url)) throw new Error("TEST_DATABASE_URL must point at a *_test database");
  const api = fileURLToPath(new URL("../apps/api/", import.meta.url));
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { cwd: api, env: { ...process.env, DATABASE_URL: url }, stdio: "inherit" });
  const script = `
    import { addCompany, upsertPostings } from "./src/services/jobs.ts";
    import { pool } from "./src/db/client.ts";
    await pool.query('truncate "user", companies, jobs, ai_runs, ai_cache, company_stats restart identity cascade');
    const c = await addCompany({ ats: "greenhouse", token: "e2eco" }, "E2E Labs", null);
    await upsertPostings([{
      source: "greenhouse", externalId: "1", title: "Software Engineer, New Grad", url: "https://boards.greenhouse.io/e2eco/jobs/1",
      applyUrl: "https://boards.greenhouse.io/e2eco/jobs/1", locationText: "Bengaluru, India", department: null, deadline: null,
      employmentType: null, postedAt: new Date().toISOString(), companyName: "E2E Labs",
      descriptionText: "We are hiring Software Engineers from the 2025 and 2026 batch. B.Tech in CSE or IT with minimum 7 CGPA. Must have: React, Node.js and SQL. Location: Bengaluru.",
    }], { companyId: c.id, companyName: "E2E Labs", boardToken: "e2eco" });
    await pool.end();
  `;
  execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { cwd: api, env: { ...process.env, DATABASE_URL: url, AI_ENABLED: "false" }, stdio: "inherit" });
}

// `node --import tsx e2e/seed.ts` (from apps/api, where tsx lives) seeds without Playwright, for the CI load job.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("e2e/seed.ts")) await seed();
