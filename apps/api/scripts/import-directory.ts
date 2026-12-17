/**
 * Load the company directory (and link-only job resources) from JSON exported from the hiring
 * companies spreadsheet, then queue every readable careers page for discovery. Idempotent.
 *
 *   pnpm db:import-directory [companies.json] [resources.json]
 * Defaults: .data/imports/hiring-companies-2026.json and .data/imports/hiring-resources-2026.json
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pool } from "../src/db/client.js";
import { importDirectory, syncDirectory, type DirectoryInput, type ResourceInput } from "../src/services/directory.js";

const root = resolve(import.meta.dirname, "../../..");
const companiesFile = resolve(process.argv[2] ?? `${root}/.data/imports/hiring-companies-2026.json`);
const resourcesFile = resolve(process.argv[3] ?? `${root}/.data/imports/hiring-resources-2026.json`);

const read = <T>(f: string): T[] => (existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T[]) : []);
const companies = read<DirectoryInput>(companiesFile);
if (!companies.length) {
  console.error(`No companies found in ${companiesFile}`);
  process.exit(1);
}
const source = companiesFile.replace(/^.*[\\/]/, "").replace(/\.json$/, "");
const r = await importDirectory(companies, read<ResourceInput>(resourcesFile), source);
await syncDirectory();
console.log(`Directory: ${r.companies} companies, ${r.queued} queued for discovery (import #${r.importId ?? "none"}), ${r.blocked} link-only, ${r.resources} resources.`);
console.log("The worker (`pnpm worker`) discovers about 8 careers pages a minute; progress is in Admin → Career pages.");
await pool.end();
