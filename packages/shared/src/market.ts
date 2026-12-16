import type { JobStructured } from "./schemas.js";

/**
 * Employer Responsiveness Index and Fresher Market Insights: pure aggregates, so the numbers on the
 * public pages can be tested and explained line by line.
 */

export interface OutcomeRow {
  userId: string;
  appliedAt: Date;
  /** First human reply matched to the application (rejection, assessment, interview or offer). Auto-confirmations don't count. */
  firstReplyAt: Date | null;
}

export interface Responsiveness {
  applications: number;
  users: number;
  replied: number;
  /** Replied / applications old enough to judge (≥ GHOST_DAYS) or already replied. */
  replyRate: number | null;
  medianDaysToReply: number | null;
  ghostRate: number | null;
  /** True when there's enough data to show the company publicly. */
  publishable: boolean;
}

export const GHOST_DAYS = 21;
export const MIN_APPLICATIONS = 10;
export const MIN_USERS = 5;

const DAY = 86_400_000;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))));
  return s[i]!;
}

export function responsiveness(rows: OutcomeRow[], now: Date = new Date()): Responsiveness {
  const judged = rows.filter((r) => r.firstReplyAt || now.getTime() - r.appliedAt.getTime() >= GHOST_DAYS * DAY);
  const replied = rows.filter((r) => r.firstReplyAt);
  const ghosted = judged.filter((r) => !r.firstReplyAt);
  const days = replied.map((r) => Math.max(0, (r.firstReplyAt!.getTime() - r.appliedAt.getTime()) / DAY));
  const users = new Set(rows.map((r) => r.userId)).size;
  const round = (x: number) => Math.round(x * 100) / 100;
  return {
    applications: rows.length,
    users,
    replied: replied.length,
    replyRate: judged.length ? round(replied.length / judged.length) : null,
    medianDaysToReply: days.length ? Math.round(median(days)! * 10) / 10 : null,
    ghostRate: judged.length ? round(ghosted.length / judged.length) : null,
    publishable: rows.length >= MIN_APPLICATIONS && users >= MIN_USERS,
  };
}

export interface MarketJob {
  structured: JobStructured;
  city: string | null;
}

export interface Insights {
  jobs: number;
  topSkills: { skill: string; jobs: number; share: number }[];
  ctcLpa: { p25: number; median: number; p75: number; n: number } | null;
  stipendMonthly: { p25: number; median: number; p75: number; n: number } | null;
  batches: { batch: number; jobs: number }[];
  cities: { city: string; jobs: number }[];
  internshipShare: number;
}

const counted = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
const top = <K>(m: Map<K, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n);

function spread(xs: number[]) {
  if (xs.length < 5) return null; // too few to be a range worth showing
  return { p25: percentile(xs, 25)!, median: median(xs)!, p75: percentile(xs, 75)!, n: xs.length };
}

export function marketInsights(jobs: MarketJob[]): Insights {
  const skills = new Map<string, number>();
  const batches = new Map<number, number>();
  const cities = new Map<string, number>();
  const ctc: number[] = [];
  const stipend: number[] = [];
  let interns = 0;
  for (const j of jobs) {
    const s = j.structured;
    for (const k of new Set(s.mustHaveSkills)) counted(skills, k);
    for (const b of s.batches ?? []) counted(batches, b);
    if (j.city) counted(cities, j.city);
    if (s.jobType === "internship") interns++;
    // A stated range counts once, at its midpoint.
    if (s.pay.ctcLpaMin != null) ctc.push(s.pay.ctcLpaMax != null ? (s.pay.ctcLpaMin + s.pay.ctcLpaMax) / 2 : s.pay.ctcLpaMin);
    if (s.pay.stipendMonthlyInr != null) stipend.push(s.pay.stipendMonthlyInr);
  }
  const n = jobs.length || 1;
  return {
    jobs: jobs.length,
    topSkills: top(skills, 15).map(([skill, c]) => ({ skill, jobs: c, share: Math.round((c / n) * 100) / 100 })),
    ctcLpa: spread(ctc),
    stipendMonthly: spread(stipend),
    batches: top(batches, 6).map(([batch, c]) => ({ batch, jobs: c })).sort((a, b) => a.batch - b.batch),
    cities: top(cities, 8).map(([city, c]) => ({ city, jobs: c })),
    internshipShare: jobs.length ? Math.round((interns / jobs.length) * 100) / 100 : 0,
  };
}
