import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { atsHint, blockedSite, cleanText, directoryCities, directoryRoles, employerType, pollMinutesFor } from "@jobradar/shared";
import { db } from "../db/client.js";
import { careerImportRows, companies, companyDirectory, jobResources } from "../db/schema.js";
import { logger } from "../lib/logger.js";
import { createImport, normalizeImportUrl } from "./careers.js";
import { slugify } from "./phase2.js";

/** One company as exported from the hiring-companies spreadsheet (see docs/company-directory.md). */
export interface DirectoryInput {
  name: string;
  careersUrl: string | null;
  category?: string | null;
  sector?: string | null;
  locations?: string[];
  jobVolume?: number | null;
  rank?: number | null;
  hiresFreshers?: boolean | null;
  roles?: string[];
  extra?: Record<string, unknown>;
}
export interface ResourceInput {
  type: string;
  name: string;
  url: string;
  focus?: string | null;
  levelOrSectors?: string | null;
  tip?: string | null;
}

const cleanList = (xs: string[] | undefined) => (xs ?? []).map((x) => cleanText(x)).filter((x): x is string => !!x);
const cleanExtra = (o: Record<string, unknown> | undefined) =>
  Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, typeof v === "string" ? cleanText(v) : v]).filter(([, v]) => v != null && v !== ""));

/** Pure mapping from a spreadsheet row to a directory row (no I/O). */
export function toDirectoryRow(r: DirectoryInput, source: string) {
  const name = cleanText(r.name)!;
  const url = normalizeImportUrl(r.careersUrl);
  const hubs = cleanList(r.locations);
  const place = directoryCities(hubs);
  const extra = cleanExtra(r.extra);
  const basis = String(extra["Estimate Basis"] ?? "");
  const block = url ? blockedSite(url) : null;
  return {
    slug: slugify(name),
    name,
    careersUrl: url ?? "",
    category: cleanText(r.category),
    employerType: employerType(r.category, r.sector),
    sector: cleanText(r.sector),
    hubs,
    cities: place.cities,
    panIndia: place.panIndia,
    remote: place.remote,
    workModel: (extra["Work Model"] as string | undefined) ?? null,
    jobVolume: r.jobVolume ?? null,
    volumeIsEstimate: !/tracker|snapshot|live/i.test(basis),
    rank: r.rank ?? null,
    hiresFreshers: r.hiresFreshers ?? null,
    roleHints: cleanList(r.roles),
    roles: directoryRoles(cleanList(r.roles)),
    atsHint: atsHint(extra["Hiring Channel & Trust Signals"] as string | undefined),
    blockedReason: !url ? "No careers link." : (block?.reason ?? null),
    source,
    extra,
  };
}

/**
 * Store the directory and send every readable careers page through discovery (the same worker queue
 * as an admin's spreadsheet upload). Re-running updates rows in place and only re-queues companies
 * that aren't tracked yet.
 */
export async function importDirectory(input: DirectoryInput[], resources: ResourceInput[], source: string, createdBy: string | null = null) {
  const rows = input.filter((r) => cleanText(r.name)).map((r) => toDirectoryRow(r, source));
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  const unique = [...bySlug.values()];

  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    await db
      .insert(companyDirectory)
      .values(chunk.map((r) => ({ ...r, discovery: r.blockedReason ? ("blocked" as const) : ("pending" as const) })))
      .onConflictDoUpdate({
        target: companyDirectory.slug,
        set: Object.fromEntries(
          ["name", "careersUrl", "category", "employerType", "sector", "hubs", "cities", "panIndia", "remote", "workModel", "jobVolume", "volumeIsEstimate", "rank", "hiresFreshers", "roleHints", "roles", "atsHint", "blockedReason", "source", "extra"].map((k) => [
            k,
            sql.raw(`excluded.${k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`),
          ]),
        ),
      });
  }

  // Queue discovery for readable rows that aren't linked to a tracked company yet.
  const toQueue = await db
    .select({ id: companyDirectory.id, name: companyDirectory.name, url: companyDirectory.careersUrl, rank: companyDirectory.rank })
    .from(companyDirectory)
    .where(
      and(
        inArray(companyDirectory.slug, unique.map((r) => r.slug)),
        sql`${companyDirectory.blockedReason} is null`,
        sql`${companyDirectory.companyId} is null`,
        // Queued before (waiting, done or failed): not again. Admin → Career pages retries failures.
        sql`${companyDirectory.importRowId} is null`,
      ),
    )
    .orderBy(companyDirectory.rank);
  let importId: number | null = null;
  if (toQueue.length) {
    const imp = await createImport(`${source} (directory)`, toQueue.map((r, i) => ({ rowNumber: i + 1, companyName: r.name, url: r.url })), createdBy);
    importId = imp.id;
    const created = await db.select({ id: careerImportRows.id, rowNumber: careerImportRows.rowNumber }).from(careerImportRows).where(eq(careerImportRows.importId, imp.id));
    const byRow = new Map(created.map((c) => [c.rowNumber, c.id]));
    for (const [i, r] of toQueue.entries()) {
      await db.update(companyDirectory).set({ importRowId: byRow.get(i + 1) ?? null, discovery: "pending", updatedAt: new Date() }).where(eq(companyDirectory.id, r.id));
    }
  }
  await db.update(companyDirectory).set({ discovery: "blocked" }).where(isNotNull(companyDirectory.blockedReason));

  let resourcesStored = 0;
  for (const [i, r] of resources.entries()) {
    const url = normalizeImportUrl(r.url);
    if (!url || !cleanText(r.name)) continue;
    const values = { kind: cleanText(r.type) ?? "Resource", name: cleanText(r.name)!, url, focus: cleanText(r.focus), level: cleanText(r.levelOrSectors), tip: cleanText(r.tip), source, position: i };
    await db.insert(jobResources).values(values).onConflictDoUpdate({ target: jobResources.url, set: values });
    resourcesStored++;
  }

  const blocked = unique.filter((r) => r.blockedReason).length;
  logger.info({ companies: unique.length, queued: toQueue.length, blocked, resources: resourcesStored }, "directory imported");
  return { companies: unique.length, queued: toQueue.length, blocked, resources: resourcesStored, importId };
}

/**
 * Copy discovery results back onto the directory and set each tracked company's poll interval from
 * its hiring volume. Cheap enough to run after every import batch.
 */
export async function syncDirectory() {
  await db.execute(sql`
    update company_directory d set company_id = r.company_id, discovery = r.status, updated_at = now()
    from career_import_rows r
    where d.import_row_id = r.id and (d.company_id is distinct from r.company_id or d.discovery is distinct from r.status)`);
  const linked = await db
    .select({ companyId: companyDirectory.companyId, jobVolume: companyDirectory.jobVolume, poll: companies.pollMinutes })
    .from(companyDirectory)
    .innerJoin(companies, eq(companies.id, companyDirectory.companyId));
  let changed = 0;
  for (const l of linked) {
    const want = pollMinutesFor(l.jobVolume);
    if (l.poll !== want) {
      await db.update(companies).set({ pollMinutes: want }).where(eq(companies.id, l.companyId!));
      changed++;
    }
  }
  return changed;
}
