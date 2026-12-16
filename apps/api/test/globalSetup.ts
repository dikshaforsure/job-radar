import { execFileSync } from "node:child_process";

/** Migrate the test database once and wipe app data, so every run starts clean. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? (await import("node:fs")).readFileSync(new URL("../../../.env", import.meta.url), "utf8").match(/^TEST_DATABASE_URL=(.*)$/m)?.[1];
  if (!url || !/_test\b/.test(url)) throw new Error("TEST_DATABASE_URL must point at a *_test database");
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { env: { ...process.env, DATABASE_URL: url }, stdio: "inherit" });
  const pg = await import("pg");
  const client = new pg.default.Client({ connectionString: url });
  await client.connect();
  await client.query(`truncate "user", companies, jobs, ai_runs, ai_cache restart identity cascade`);
  await client.end();
}
