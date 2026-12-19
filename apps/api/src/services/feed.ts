import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { affinityBoost, directoryBoost, evaluateEligibility, learnAffinity, scoreJob, type Affinity, type LearnEvent, type Profile } from "@jobradar/shared";
import { createHash } from "node:crypto";
import { env } from "../config.js";
import { onBoardChanged } from "./live.js";
import { db } from "../db/client.js";
import { applications, companyDirectory, interactions, jobs } from "../db/schema.js";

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
  /** Employer bucket from the company directory (it_services, gcc_mnc, unicorn…). */
  employerType?: string;
  page?: number;
}

const PAGE = 20;
const WINDOW_DAYS = 45;

/**
 * Personal feed. SQL narrows to open, India, tech, entry-level jobs from the last 45 days that the
 * user hasn't dismissed; TypeScript then runs eligibility and scoring (pure, explainable) and sorts.
 */
// Tests write jobs and read the feed straight after, so they skip the snapshot.
const CANDIDATE_TTL_MS = env.NODE_ENV === "test" ? 0 : 60_000;
type Candidate = {
  id: string;
  title: string;
  companyName: string;
  locationText: string;
  applyUrl: string;
  structured: (typeof jobs.$inferSelect)["structured"];
  structuredBy: (typeof jobs.$inferSelect)["structuredBy"];
  firstSeenAt: Date;
  deadline: string | null;
  source: string;
  /** From the company directory, when the job's company is in it. */
  employerType: string | null;
  sector: string | null;
  hiresFreshers: boolean | null;
};
let candidates: { at: number; rows: Candidate[] } | null = null;
let loading: Promise<Candidate[]> | null = null;

/**
 * Open India entry-level tech jobs from the last WINDOW_DAYS. The same for every user and changed only
 * by ingestion, so one snapshot serves all feeds for a minute; concurrent misses share one query.
 */
async function candidateJobs(now: Date): Promise<Candidate[]> {
  if (candidates && Date.now() - candidates.at < CANDIDATE_TTL_MS) return candidates.rows;
  loading ??= db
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
      employerType: companyDirectory.employerType,
      sector: companyDirectory.sector,
      hiresFreshers: companyDirectory.hiresFreshers,
    })
    .from(jobs)
    .leftJoin(companyDirectory, eq(companyDirectory.companyId, jobs.companyId))
    .where(and(isNull(jobs.closedAt), eq(jobs.hidden, false), eq(jobs.isIndia, true), eq(jobs.isTech, true), eq(jobs.isEntry, true), gte(jobs.firstSeenAt, new Date(now.getTime() - WINDOW_DAYS * 864e5))))
    .orderBy(desc(jobs.firstSeenAt))
    .limit(3000)
    .then((rows) => {
      candidates = { at: Date.now(), rows: rows as Candidate[] };
      return candidates.rows;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Tests and admin hides call this so a change shows up at once. */
export const clearFeedCache = () => {
  candidates = null;
};

/** Frees every feed cache. The memory guard calls this; the next request rebuilds what it needs. */
export const dropFeedCaches = () => {
  const users = scoredCache.size;
  candidates = null;
  scoredCache.clear();
  return users;
};

// ---------------------------------------------------------------- per-user scored list
// Scoring every candidate is the same work for page 1, page 2 and every bucket tab. It is kept per
// user until their profile or the snapshot changes, or a board change (save, dismiss, apply; from
// any API copy, via LISTEN/NOTIFY) invalidates it.
const SCORED_TTL_MS = env.NODE_ENV === "test" ? 0 : 60_000;
const MAX_USERS = env.FEED_CACHE_USERS;
const scoredCache = new Map<string, { key: string; at: number; scored: ReturnType<typeof scoreAll> }>();
export const invalidateUserFeed = (userId: string) => void scoredCache.delete(userId);
onBoardChanged(invalidateUserFeed);

const companyKey = (s: string) =>
  s.toLowerCase().replace(/\b(pvt|private|ltd|limited|inc|llp|india)\b/g, "").replace(/[^a-z0-9]/g, "");

/** Drop a partner copy (Adzuna) of a role we already have from the company's own board. */
export function preferOfficial<T extends { source: string; companyName: string; title: string }>(rows: T[]): T[] {
  const key = (r: T) => `${companyKey(r.companyName)}|${r.title.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const official = new Set(rows.filter((r) => r.source !== "adzuna").map(key));
  return rows.filter((r) => r.source !== "adzuna" || !official.has(key(r)));
}

function scoreAll(rows: Candidate[], profile: Profile, affinity: Affinity, saved: Set<string>, now: Date) {
  // Companies often post the same role twice (one per city or team). Show it once.
  const seenKey = new Set<string>();
  return preferOfficial(rows)
    .filter((r) => {
      const k = `${r.companyName}|${r.title.toLowerCase()}|${r.locationText.toLowerCase()}`;
      if (seenKey.has(k)) return false;
      seenKey.add(k);
      return true;
    })
    .map((r) => {
      const eligibility = evaluateEligibility(profile, r.structured);
      const base = scoreJob(profile, { title: r.title, structured: r.structured, firstSeenAt: r.firstSeenAt }, now);
      const boost = affinityBoost(affinity, { companyName: r.companyName, title: r.title, skills: [...r.structured.mustHaveSkills, ...r.structured.niceToHaveSkills] });
      const dir = directoryBoost(r);
      const reasons = [boost.reason, ...base.reasons, dir.reason].filter((x): x is string => !!x);
      const score = { ...base, score: Math.max(0, Math.min(100, base.score + boost.points + dir.points)), reasons };
      return { ...r, eligibility: eligibility.overall, eligibilityChecks: eligibility.checks, ...score, because: boost.reason, saved: saved.has(r.id), fresh: now.getTime() - r.firstSeenAt.getTime() < 864e5 };
    });
}

async function scoredFor(userId: string, profile: Profile, now: Date) {
  const all = await candidateJobs(now);
  const key = `${candidates?.at ?? 0}|${createHash("sha1").update(JSON.stringify(profile)).digest("base64")}`;
  const hit = scoredCache.get(userId);
  if (hit && hit.key === key && Date.now() - hit.at < SCORED_TTL_MS) return hit.scored;
  // One read of the user's saves and dismissals, alongside the learning signal.
  const [mine, affinity] = await Promise.all([
    db.select({ id: interactions.jobId, type: interactions.type }).from(interactions).where(and(eq(interactions.userId, userId), sql`${interactions.type} in ('save', 'dismiss')`)),
    userAffinity(userId, now),
  ]);
  const dismissed = new Set(mine.filter((r) => r.type === "dismiss").map((r) => r.id));
  const saved = new Set(mine.filter((r) => r.type === "save").map((r) => r.id));
  const scored = scoreAll(all.filter((r) => !dismissed.has(r.id)), profile, affinity, saved, now);
  if (MAX_USERS === 0) return scored;
  if (scoredCache.size >= MAX_USERS) scoredCache.delete(scoredCache.keys().next().value!);
  scoredCache.set(userId, { key, at: Date.now(), scored });
  return scored;
}

export async function buildFeed(userId: string, profile: Profile, f: FeedFilters, now = new Date()) {
  const q = f.q?.toLowerCase();
  const scored = (await scoredFor(userId, profile, now))
    .filter((r) => {
      const s = r.structured;
      if (f.freshOnly && !r.fresh) return false;
      if (q && !r.title.toLowerCase().includes(q) && !r.companyName.toLowerCase().includes(q)) return false;
      if (f.eligibleOnly && r.eligibility !== "eligible") return false;
      // A partner ad is a snippet: "no rules found" there doesn't mean the posting has none.
      if (f.eligibleOnly && r.source === "adzuna" && !r.eligibilityChecks.length) return false;
      if (f.jobType && s.jobType !== f.jobType) return false;
      if (f.mode && s.mode !== f.mode) return false;
      if (f.employerType && r.employerType !== f.employerType) return false;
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


/** Learning feed: the user's saves, applications and dismissals over the last 120 days, decayed. */
export async function userAffinity(userId: string, now = new Date()): Promise<Affinity> {
  const since = new Date(now.getTime() - 120 * 864e5);
  const [inter, apps] = await Promise.all([
    db
      .select({ type: interactions.type, reason: interactions.reason, at: interactions.createdAt, companyName: jobs.companyName, title: jobs.title, structured: jobs.structured })
      .from(interactions)
      .innerJoin(jobs, eq(jobs.id, interactions.jobId))
      .where(and(eq(interactions.userId, userId), gte(interactions.createdAt, since))),
    db
      .select({ at: applications.createdAt, companyName: jobs.companyName, title: jobs.title, structured: jobs.structured })
      .from(applications)
      .innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(and(eq(applications.userId, userId), gte(applications.createdAt, since))),
  ]);
  const skills = (s: { mustHaveSkills: string[]; niceToHaveSkills: string[] }) => [...s.mustHaveSkills, ...s.niceToHaveSkills];
  const events: LearnEvent[] = [
    ...inter
      .filter((i) => i.type === "save" || i.type === "dismiss")
      .map((i) => ({ type: i.type as "save" | "dismiss", reason: i.reason, at: i.at, job: { companyName: i.companyName, title: i.title, skills: skills(i.structured) } })),
    ...apps.map((a) => ({ type: "apply" as const, at: a.at, job: { companyName: a.companyName, title: a.title, skills: skills(a.structured) } })),
  ];
  return learnAffinity(events, now);
}
