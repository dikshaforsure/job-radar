import { and, desc, eq, gte, isNull, notInArray, sql } from "drizzle-orm";
import { evaluateEligibility, scoreJob, type Profile } from "@jobradar/shared";
import { db } from "../db/client.js";
import { interactions, jobs } from "../db/schema.js";

export interface FeedFilters {
  bucket?: "strong" | "stretch" | "all";
  eligibleOnly?: boolean;
  freshOnly?: boolean;
  jobType?: "internship" | "full_time";
  mode?: "onsite" | "hybrid" | "remote";
  city?: string;
  skill?: string;
  minPay?: number;
  q?: string;
  page?: number;
}

const PAGE = 20;
const WINDOW_DAYS = 45;

/**
 * Personal feed. SQL narrows to open, India, tech, entry-level jobs from the last 45 days that the
 * user hasn't dismissed; TypeScript then runs eligibility and scoring (pure, explainable) and sorts.
 */
export async function buildFeed(userId: string, profile: Profile, f: FeedFilters, now = new Date()) {
  const dismissed = db.select({ id: interactions.jobId }).from(interactions).where(and(eq(interactions.userId, userId), eq(interactions.type, "dismiss")));
  const conds = [
    isNull(jobs.closedAt),
    eq(jobs.isIndia, true),
    eq(jobs.isTech, true),
    eq(jobs.isEntry, true),
    gte(jobs.firstSeenAt, new Date(now.getTime() - WINDOW_DAYS * 864e5)),
    notInArray(jobs.id, dismissed),
  ];
  if (f.freshOnly) conds.push(gte(jobs.firstSeenAt, new Date(now.getTime() - 864e5)));
  if (f.q) conds.push(sql`(${jobs.title} ilike ${"%" + f.q + "%"} or ${jobs.companyName} ilike ${"%" + f.q + "%"})`);

  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      companyName: jobs.companyName,
      locationText: jobs.locationText,
      applyUrl: jobs.applyUrl,
      structured: jobs.structured,
      structuredBy: jobs.structuredBy,
      firstSeenAt: jobs.firstSeenAt,
      deadline: jobs.deadline,
      source: jobs.source,
    })
    .from(jobs)
    .where(and(...conds))
    .orderBy(desc(jobs.firstSeenAt))
    .limit(3000);

  const saved = new Set(
    (await db.select({ id: interactions.jobId }).from(interactions).where(and(eq(interactions.userId, userId), eq(interactions.type, "save")))).map((r) => r.id),
  );

  // Companies often post the same role twice (one per city or team). Show it once.
  const seenKey = new Set<string>();
  const unique = rows.filter((r) => {
    const k = `${r.companyName}|${r.title.toLowerCase()}|${r.locationText.toLowerCase()}`;
    if (seenKey.has(k)) return false;
    seenKey.add(k);
    return true;
  });

  const scored = unique
    .map((r) => {
      const eligibility = evaluateEligibility(profile, r.structured);
      const score = scoreJob(profile, { title: r.title, structured: r.structured, firstSeenAt: r.firstSeenAt }, now);
      return { ...r, eligibility: eligibility.overall, eligibilityChecks: eligibility.checks, ...score, saved: saved.has(r.id), fresh: now.getTime() - r.firstSeenAt.getTime() < 864e5 };
    })
    .filter((r) => {
      const s = r.structured;
      if (f.eligibleOnly && r.eligibility !== "eligible") return false;
      if (f.jobType && s.jobType !== f.jobType) return false;
      if (f.mode && s.mode !== f.mode) return false;
      if (f.city && !s.locations.some((l) => l.city === f.city)) return false;
      if (f.skill && ![...s.mustHaveSkills, ...s.niceToHaveSkills].some((k) => k.toLowerCase() === f.skill!.toLowerCase())) return false;
      if (f.minPay != null) {
        const pay = s.jobType === "internship" ? s.pay.stipendMonthlyInr : (s.pay.ctcLpaMax ?? s.pay.ctcLpaMin);
        if (pay != null && pay < f.minPay) return false;
      }
      return true;
    });

  const counts = {
    strong: scored.filter((r) => r.bucket === "strong" && r.eligibility !== "mismatch").length,
    stretch: scored.filter((r) => r.bucket === "stretch" && r.eligibility !== "mismatch").length,
    mismatch: scored.filter((r) => r.eligibility === "mismatch").length,
    total: scored.length,
  };

  const bucketRank = { strong: 0, stretch: 1, weak: 2 } as const;
  // Strong and Stretch hold only jobs you can apply to; mismatches appear in All, last, with the reason.
  let list = scored.filter((r) => (f.bucket && f.bucket !== "all" ? r.bucket === f.bucket && r.eligibility !== "mismatch" : true));
  // Mismatches sink to the bottom; they are shown, never silently hidden.
  list.sort(
    (a, b) =>
      Number(a.eligibility === "mismatch") - Number(b.eligibility === "mismatch") ||
      bucketRank[a.bucket] - bucketRank[b.bucket] ||
      b.score - a.score,
  );
  list = diversify(list, 2, 10);

  const page = Math.max(1, f.page ?? 1);
  const items = list.slice((page - 1) * PAGE, page * PAGE).map(({ structured, eligibilityChecks, ...rest }) => ({
    ...rest,
    level: structured.level,
    jobType: structured.jobType,
    mode: structured.mode,
    pay: structured.pay,
    batches: structured.batches,
    blockers: eligibilityChecks.filter((c) => c.status !== "pass").map((c) => c.detail),
    strip: eligibilityStrip(eligibilityChecks, rest.matchedMustHave.length, rest.matchedMustHave.length + rest.missingMustHave.length),
  }));
  return { items, counts, page, hasMore: list.length > page * PAGE };
}

type SlotStatus = "pass" | "fail" | "unknown" | "na";
const worst = (xs: SlotStatus[]): SlotStatus =>
  xs.includes("fail") ? "fail" : xs.includes("unknown") ? "unknown" : xs.includes("pass") ? "pass" : "na";

/** Three fixed slots so every row in the feed reads the same way: batch, education, skills. */
export function eligibilityStrip(checks: { key: string; status: "pass" | "fail" | "unknown" }[], matched: number, total: number) {
  const of = (keys: string[]) => worst(checks.filter((c) => keys.includes(c.key)).map((c) => c.status));
  return {
    batch: of(["batch", "experience", "level"]),
    education: of(["degree", "branch", "cgpa", "backlogs"]),
    skills: (total === 0 ? "na" : matched === total ? "pass" : matched === 0 ? "fail" : "unknown") as SlotStatus,
    skillsMatched: matched,
    skillsTotal: total,
  };
}

/** At most `perCompany` jobs from one company in the first `window` results. */
export function diversify<T extends { companyName: string }>(list: T[], perCompany: number, window: number): T[] {
  const head: T[] = [];
  const deferred: T[] = [];
  const seen = new Map<string, number>();
  for (const item of list) {
    const n = seen.get(item.companyName) ?? 0;
    if (head.length < window && n >= perCompany) deferred.push(item);
    else {
      head.push(item);
      seen.set(item.companyName, n + 1);
    }
  }
  return [...head.slice(0, window), ...deferred, ...head.slice(window)].filter((x, i, arr) => arr.indexOf(x) === i);
}

export async function feedStats() {
  const [r] = await db
    .select({
      open: sql<number>`count(*) filter (where ${jobs.closedAt} is null)::int`,
      india: sql<number>`count(*) filter (where ${jobs.closedAt} is null and ${jobs.isIndia})::int`,
      indiaTech: sql<number>`count(*) filter (where ${jobs.closedAt} is null and ${jobs.isIndia} and ${jobs.isTech})::int`,
      indiaTechEntry: sql<number>`count(*) filter (where ${jobs.closedAt} is null and ${jobs.isIndia} and ${jobs.isTech} and ${jobs.isEntry})::int`,
      fresh7d: sql<number>`count(*) filter (where ${jobs.closedAt} is null and ${jobs.isIndia} and ${jobs.isTech} and ${jobs.isEntry} and ${jobs.firstSeenAt} > now() - interval '7 days')::int`,
      aiStructured: sql<number>`count(*) filter (where ${jobs.structuredBy} = 'ai')::int`,
    })
    .from(jobs);
  return r!;
}

