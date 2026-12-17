import { Router } from "express";
import { and, asc, desc, eq, ilike, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { directoryMatch, EMPLOYER_TYPE_LABEL } from "@jobradar/shared";
import { db } from "../db/client.js";
import { companyDirectory, jobResources } from "../db/schema.js";
import { handler, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";
import { requireProfile } from "../services/apply.js";

const EmployerType = z.enum(Object.keys(EMPLOYER_TYPE_LABEL) as [string, ...string[]]);
const Query = z.object({
  q: z.string().trim().max(80).optional(),
  city: z.string().trim().max(60).optional(),
  role: z.string().trim().max(40).optional(),
  type: EmployerType.optional(),
  sector: z.string().trim().max(80).optional(),
  freshers: z.enum(["1", "true"]).optional(),
  page: z.coerce.number().int().min(1).max(50).default(1),
});
const PAGE = 30;

/**
 * Open India jobs we track for a directory company. Table names are spelled out: Drizzle prints bare
 * column names inside a select-list subquery, and a bare "company_id" would bind to j.company_id.
 */
const openJobs = sql<number>`(select count(*)::int from jobs j where j.company_id = "company_directory"."company_id" and j.closed_at is null and j.hidden = false and j.is_india)`;

const publicFields = {
  slug: companyDirectory.slug,
  name: companyDirectory.name,
  careersUrl: companyDirectory.careersUrl,
  employerType: companyDirectory.employerType,
  sector: companyDirectory.sector,
  cities: companyDirectory.cities,
  hubs: companyDirectory.hubs,
  panIndia: companyDirectory.panIndia,
  remote: companyDirectory.remote,
  workModel: companyDirectory.workModel,
  jobVolume: companyDirectory.jobVolume,
  volumeIsEstimate: companyDirectory.volumeIsEstimate,
  hiresFreshers: companyDirectory.hiresFreshers,
  roleHints: companyDirectory.roleHints,
  roles: companyDirectory.roles,
  tracked: sql<boolean>`${companyDirectory.companyId} is not null`,
  linkOnly: sql<boolean>`${companyDirectory.blockedReason} is not null`,
  openJobs,
};

// ================================================================ public directory
export const directoryPublicRouter = Router();

directoryPublicRouter.get(
  "/directory",
  handler(async (req, res) => {
    const f = parse(Query, req.query);
    const where: SQL[] = [];
    if (f.q) where.push(ilike(companyDirectory.name, `%${f.q.replace(/[%_\\]/g, "\\$&")}%`));
    if (f.city) where.push(sql`(${f.city} = any(${companyDirectory.cities}) or ${companyDirectory.panIndia})`);
    if (f.role) where.push(sql`${f.role} = any(${companyDirectory.roles})`);
    if (f.type) where.push(eq(companyDirectory.employerType, f.type));
    if (f.sector) where.push(eq(companyDirectory.sector, f.sector));
    if (f.freshers) where.push(eq(companyDirectory.hiresFreshers, true));
    const cond = where.length ? and(...where) : undefined;
    const [items, [total], sectors, types] = await Promise.all([
      db.select(publicFields).from(companyDirectory).where(cond).orderBy(sql`${companyDirectory.jobVolume} desc nulls last`, asc(companyDirectory.name)).limit(PAGE).offset((f.page - 1) * PAGE),
      db.select({ n: sql<number>`count(*)::int` }).from(companyDirectory).where(cond),
      db.select({ value: companyDirectory.sector, n: sql<number>`count(*)::int` }).from(companyDirectory).groupBy(companyDirectory.sector).orderBy(desc(sql`count(*)`)),
      db.select({ value: companyDirectory.employerType, n: sql<number>`count(*)::int` }).from(companyDirectory).groupBy(companyDirectory.employerType).orderBy(desc(sql`count(*)`)),
    ]);
    res.setHeader("cache-control", "public, max-age=600, stale-while-revalidate=3600");
    res.json({
      items,
      total: total?.n ?? 0,
      page: f.page,
      hasMore: (total?.n ?? 0) > f.page * PAGE,
      facets: { sectors: sectors.filter((s) => s.value), types: types.map((t) => ({ ...t, label: EMPLOYER_TYPE_LABEL[t.value as keyof typeof EMPLOYER_TYPE_LABEL] ?? t.value })) },
    });
  }),
);

directoryPublicRouter.get(
  "/resources",
  handler(async (_req, res) => {
    const rows = await db.select().from(jobResources).orderBy(asc(jobResources.position));
    res.setHeader("cache-control", "public, max-age=3600");
    res.json({ items: rows.map(({ id: _id, source: _s, position: _p, ...r }) => r) });
  }),
);

// ================================================================ signed-in suggestions
export const directoryRouter = Router();

/**
 * Directory companies that fit this student's roles and cities, best first. Each card says why, and
 * whether Job Radar already reads its jobs (then they're in the feed) or it's a link to open.
 */
directoryRouter.get(
  "/suggestions",
  handler(async (req, res) => {
    const profile = await requireProfile((req as AuthedRequest).userId);
    const all = await db.select(publicFields).from(companyDirectory).where(isNull(companyDirectory.blockedReason));
    const prefs = {
      roles: profile.preferences.roles,
      locations: profile.preferences.locations,
      remoteOk: profile.preferences.modes.length === 0 || profile.preferences.modes.includes("remote"),
      experienceMonths: profile.experienceMonths,
    };
    const ranked = all
      .map((e) => ({ ...e, match: directoryMatch(e, prefs) }))
      .filter((e) => e.match.score > 0)
      .sort((a, b) => b.match.score - a.match.score || (b.jobVolume ?? 0) - (a.jobVolume ?? 0))
      .slice(0, 24);
    res.json({ items: ranked, considered: all.length });
  }),
);
