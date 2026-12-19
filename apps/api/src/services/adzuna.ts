import { and, eq, isNull, lt, sql } from "drizzle-orm";
import type { NormalizedPosting } from "@jobradar/ats";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { jobs } from "../db/schema.js";
import { logger } from "../lib/logger.js";
import { upsertPostings } from "./jobs.js";

/**
 * Adzuna (licensed partner feed). See docs/adzuna.md for the terms this follows: every displayed ad
 * carries an Adzuna label, ads are left out of public pages and statistics, and they can be deleted
 * in one statement if the agreement ends. The API returns a snippet of the description, not all of it.
 */
export interface AdzunaJob {
  id: string | number;
  title: string;
  description?: string;
  redirect_url: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  contract_time?: string;
  category?: { label?: string; tag?: string };
}

const PAGE_SIZE = 50;
/** An ad not seen in results for this long is treated as gone; Adzuna doesn't tell us when one closes. */
const EXPIRE_DAYS = 21;

/**
 * Each query carries a fresher word, which Adzuna matches against the full ad. That matters because
 * the snippet we get back often cuts off before the experience line.
 */
const IT = "it-jobs";
export const ADZUNA_QUERIES: { what: string; category?: string }[] = [
  { what: "fresher", category: IT },
  { what: "freshers", category: IT },
  { what: "trainee", category: IT },
  { what: "intern", category: IT },
  { what: "internship", category: IT },
  { what: "graduate engineer", category: IT },
  { what: "entry level", category: IT },
  { what: "junior developer" },
  { what: "junior engineer software" },
  { what: "associate software engineer" },
  { what: "graduate engineer trainee" },
  { what: "software engineer fresher" },
  { what: "software intern" },
  { what: "data analyst fresher" },
  { what: "data science intern" },
  { what: "test engineer fresher" },
  { what: "cloud devops fresher" },
];
const EXCLUDE = "senior lead principal manager director architect";

export function normalizeAdzuna(results: AdzunaJob[]): NormalizedPosting[] {
  const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return results
    .filter((j) => j.id && j.title && /^https?:\/\//.test(j.redirect_url ?? ""))
    .map((j) => ({
      source: "adzuna" as const,
      externalId: String(j.id),
      title: strip(j.title),
      url: j.redirect_url,
      applyUrl: j.redirect_url,
      locationText: [j.location?.display_name, "India"].filter(Boolean).join(", "),
      department: j.category?.label ?? null,
      deadline: null,
      employmentType: j.contract_time ?? null,
      postedAt: j.created ?? null,
      descriptionText: strip(j.description ?? ""),
      companyName: j.company?.display_name ?? null,
    }));
}

export const adzunaConfigured = () => Boolean(env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY);

/** True when keys are set and nothing has been read yet, so the worker can start without waiting for the nightly run. */
export async function adzunaNeedsFirstRun() {
  if (!adzunaConfigured()) return false;
  const [row] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.source, "adzuna")).limit(1);
  return !row;
}

/**
 * Read page 1 of every query, then page 2, and so on, until results run out or the call budget is
 * spent, so a small budget still covers every kind of role. Runs only when both keys are set.
 */
export async function ingestAdzuna(fetchImpl: typeof fetch = fetch, opts: { maxCalls?: number; delayMs?: number } = {}) {
  if (!adzunaConfigured()) return { skipped: true, calls: 0, stored: 0, expired: 0, stopped: null as string | null };
  const maxCalls = opts.maxCalls ?? env.ADZUNA_MAX_CALLS;
  const delayMs = opts.delayMs ?? 2500;
  // The first run looks back a month; nightly runs overlap by a few days in case one is missed.
  const maxDaysOld = (await adzunaNeedsFirstRun()) ? "30" : "4";
  const seen = new Set<string>();
  let calls = 0;
  let stored = 0;
  let stopped: string | null = null;
  let open = [...ADZUNA_QUERIES];

  for (let page = 1; open.length && !stopped; page++) {
    const next: typeof open = [];
    for (const q of open) {
      if (calls >= maxCalls) {
        stopped = "call budget used";
        break;
      }
      if (calls) await new Promise((r) => setTimeout(r, delayMs));
      calls++;
      const u = new URL(`https://api.adzuna.com/v1/api/jobs/in/search/${page}`);
      u.search = new URLSearchParams({
        app_id: env.ADZUNA_APP_ID!,
        app_key: env.ADZUNA_APP_KEY!,
        what: q.what,
        what_exclude: EXCLUDE,
        ...(q.category ? { category: q.category } : {}),
        results_per_page: String(PAGE_SIZE),
        max_days_old: maxDaysOld,
        sort_by: "date",
        "content-type": "application/json",
      }).toString();
      try {
        const res = await fetchImpl(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        if (!res.ok) {
          logger.warn({ status: res.status, what: q.what, page }, "adzuna query failed");
          // A bad key or a used-up quota fails every call, so stop instead of spending the rest.
          if ([401, 403, 410, 429].includes(res.status)) {
            stopped = `HTTP ${res.status}`;
            break;
          }
          continue;
        }
        const results = ((await res.json()) as { results?: AdzunaJob[] }).results ?? [];
        // The same ad matches several queries; one statement can't write a row twice.
        const fresh = normalizeAdzuna(results).filter((p) => !seen.has(p.externalId) && seen.add(p.externalId));
        stored += (await upsertPostings(fresh, { companyId: null, companyName: "Company not named", boardToken: "adzuna", trust: "partner" })).ids.length;
        if (results.length === PAGE_SIZE) next.push(q);
      } catch (e) {
        // Never log the URL: it carries the key.
        logger.warn({ err: (e as Error).name, what: q.what, page }, "adzuna query failed");
      }
    }
    open = next;
  }

  const gone = await db
    .update(jobs)
    .set({ closedAt: new Date() })
    .where(and(eq(jobs.source, "adzuna"), isNull(jobs.closedAt), lt(jobs.lastSeenAt, sql`now() - make_interval(days => ${EXPIRE_DAYS})`)))
    .returning({ id: jobs.id });
  return { skipped: false, calls, stored, expired: gone.length, stopped };
}
