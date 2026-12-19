import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { fetchBoard, parseJsonLdJobs, type BoardRef, type FetchResult, type NormalizedPosting } from "@jobradar/ats";
import { checkScam, extractJobRules, isEntryLevel, isIndiaEligible, isTechRole, mergeStructured, prettyCompanyName, type JobStructured } from "@jobradar/shared";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { companies, jobs } from "../db/schema.js";
import { AiUnavailableError, runAiTask } from "../ai/runAiTask.js";
import { extractJdTask } from "../ai/tasks.js";
import { logger } from "../lib/logger.js";
import { safeFetchText } from "../lib/safeFetch.js";

export const rawHash = (p: NormalizedPosting) =>
  createHash("sha256").update(`${p.title}\n${p.locationText}\n${p.descriptionText}`).digest("hex").slice(0, 32);

export const dedupeKeyFor = (p: NormalizedPosting, boardToken: string | null) =>
  p.source === "jsonld" ? `jsonld:${p.url}` : `${p.source}:${(boardToken ?? "").toLowerCase()}:${p.externalId}`;

function derived(p: NormalizedPosting, s: JobStructured) {
  return {
    isIndia: isIndiaEligible(s.locations, s.requiresForeignWorkAuth),
    isTech: isTechRole(p.title, p.department),
    isEntry: isEntryLevel(s),
  };
}

/**
 * Insert new postings, refresh changed ones (rules re-run, AI re-queued) and touch unchanged ones.
 * Returns ids whose text changed and that are worth AI extraction (India + tech + entry-level).
 */
export async function upsertPostings(
  postings: NormalizedPosting[],
  opts: { companyId: number | null; companyName: string; boardToken: string | null; addedBy?: string | null; trust?: "official" | "partner" | "community" },
): Promise<{ changed: string[]; ids: string[] }> {
  if (!postings.length) return { changed: [], ids: [] };
  const now = new Date();
  const rows = postings.map((p) => {
    const structured = extractJobRules({ title: p.title, locationText: p.locationText, descriptionText: p.descriptionText });
    if (p.deadline && !structured.deadline) structured.deadline = p.deadline;
    // Feeds from known ATS hosts are the company's own; career pages and partners get the scam check.
    // Adzuna links all go to adzuna.in, which never matches the employer's name, so the link is left out.
    const scam =
      p.source === "jsonld" || p.source === "adzuna"
        ? checkScam({ text: `${p.title}\n${p.descriptionText}`, url: p.source === "adzuna" ? null : p.applyUrl, companyName: p.companyName ?? opts.companyName })
        : null;
    return {
      dedupeKey: dedupeKeyFor(p, opts.boardToken),
      trust: opts.trust ?? (p.source === "adzuna" ? ("partner" as const) : ("official" as const)),
      scam,
      hidden: scam?.level === "block",
      source: p.source,
      companyId: opts.companyId,
      companyName: prettyCompanyName(opts.companyId ? opts.companyName : p.companyName || opts.companyName),
      externalId: p.externalId,
      title: p.title,
      url: p.url,
      applyUrl: p.applyUrl,
      locationText: p.locationText,
      department: p.department,
      employmentType: p.employmentType,
      postedAt: p.postedAt && !Number.isNaN(Date.parse(p.postedAt)) ? new Date(p.postedAt) : null,
      deadline: p.deadline,
      descriptionText: p.descriptionText,
      rawHash: rawHash(p),
      structured,
      structuredBy: "rules" as const,
      ...derived(p, structured),
      lastSeenAt: now,
      addedBy: opts.addedBy ?? null,
    };
  });

  const changed: string[] = [];
  const ids: string[] = [];
  // Chunk to keep statements small on big boards.
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const result = await db
      .insert(jobs)
      .values(chunk)
      .onConflictDoUpdate({
        target: jobs.dedupeKey,
        set: {
          lastSeenAt: now,
          closedAt: null,
          // Only overwrite content when the posting text actually changed.
          title: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.title} else excluded.title end`,
          locationText: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.locationText} else excluded.location_text end`,
          descriptionText: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.descriptionText} else excluded.description_text end`,
          structured: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.structured} else excluded.structured end`,
          structuredBy: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.structuredBy} else 'rules' end`,
          isIndia: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.isIndia} else excluded.is_india end`,
          isTech: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.isTech} else excluded.is_tech end`,
          isEntry: sql`case when ${jobs.rawHash} = excluded.raw_hash then ${jobs.isEntry} else excluded.is_entry end`,
          rawHash: sql`excluded.raw_hash`,
          deadline: sql`excluded.deadline`,
          applyUrl: sql`excluded.apply_url`,
          scam: sql`excluded.scam`,
          // An admin's decision to hide a job sticks; a block-level scam result always hides it.
          hidden: sql`${jobs.hidden} or excluded.hidden`,
        },
      })
      .returning({ id: jobs.id, structuredHash: jobs.structuredHash, rawHash: jobs.rawHash, isIndia: jobs.isIndia, isTech: jobs.isTech, isEntry: jobs.isEntry });
    for (const r of result) {
      ids.push(r.id);
      if (r.structuredHash !== r.rawHash && r.isIndia && r.isTech && r.isEntry) changed.push(r.id);
    }
  }
  return { changed, ids };
}

/** Fetch one company board, store postings, close the ones that disappeared. */
export async function ingestCompany(companyId: number): Promise<{ status: string; total: number; toExtract: string[] }> {
  const [c] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
  if (!c || !c.active) return { status: "skipped", total: 0, toExtract: [] };
  const res = c.ats === "jsonld" ? await fetchCareerPage(c.token) : await fetchBoard({ ats: c.ats, token: c.token }, { etag: c.etag });
  const now = new Date();
  const jitterMin = Math.floor(Math.random() * 10);

  if (res.status === "error" || res.status === "not_found") {
    const failures = c.failureCount + 1;
    const backoffMin = Math.min(24 * 60, c.pollMinutes * 2 ** Math.min(failures, 5));
    await db
      .update(companies)
      .set({
        failureCount: failures,
        lastError: res.error ?? res.status,
        lastFetchedAt: now,
        nextFetchAt: new Date(now.getTime() + (backoffMin + jitterMin) * 60_000),
        // A board that 404s five times in a row has moved or closed.
        active: !(res.status === "not_found" && failures >= 5),
      })
      .where(eq(companies.id, c.id));
    return { status: res.status, total: 0, toExtract: [] };
  }

  let toExtract: string[] = [];
  let total = 0;
  if (res.status === "ok") {
    const { changed, ids } = await upsertPostings(res.postings, { companyId: c.id, companyName: c.name, boardToken: c.token });
    toExtract = changed;
    total = ids.length;
    // Anything from this board we didn't see this time has been taken down.
    const closeWhere = ids.length
      ? and(eq(jobs.companyId, c.id), isNull(jobs.closedAt), notInArray(jobs.id, ids))
      : and(eq(jobs.companyId, c.id), isNull(jobs.closedAt));
    await db.update(jobs).set({ closedAt: now }).where(closeWhere);
  }
  await db
    .update(companies)
    .set({
      etag: res.etag ?? c.etag,
      failureCount: 0,
      lastError: null,
      lastFetchedAt: now,
      nextFetchAt: new Date(now.getTime() + (Math.max(30, c.pollMinutes) + jitterMin) * 60_000),
    })
    .where(eq(companies.id, c.id));
  return { status: res.status, total, toExtract };
}

/** Career pages that publish schema.org JobPosting data are read through the SSRF-safe fetcher. */
export async function fetchCareerPage(url: string): Promise<FetchResult> {
  try {
    const page = await safeFetchText(url);
    if (page.status === 404 || page.status === 410) return { status: "not_found", postings: [], etag: null };
    if (page.status >= 400) return { status: "error", postings: [], etag: null, error: `HTTP ${page.status}` };
    return { status: "ok", postings: parseJsonLdJobs(page.body, page.finalUrl).slice(0, 200), etag: null };
  } catch (e) {
    return { status: "error", postings: [], etag: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Run AI extraction for one job and merge it with the rules result. Safe to call repeatedly. */
export async function aiExtractJob(jobId: string): Promise<"done" | "skipped" | "unavailable"> {
  const [j] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!j || j.structuredHash === j.rawHash) return "skipped";
  try {
    const ai = await runAiTask(extractJdTask, { JOB: `Title: ${j.title}\nLocation: ${j.locationText}\n\n${j.descriptionText.slice(0, 12000)}` });
    const rules = extractJobRules({ title: j.title, locationText: j.locationText, descriptionText: j.descriptionText });
    const merged = mergeStructured(rules, ai);
    await db
      .update(jobs)
      .set({
        structured: merged,
        structuredBy: "ai",
        structuredHash: j.rawHash,
        isIndia: isIndiaEligible(merged.locations, merged.requiresForeignWorkAuth),
        isEntry: isEntryLevel(merged),
      })
      .where(eq(jobs.id, jobId));
    return "done";
  } catch (e) {
    if (e instanceof AiUnavailableError) {
      logger.debug({ jobId, reason: e.reason }, "ai extraction unavailable; keeping rules result");
      return "unavailable";
    }
    throw e;
  }
}

export async function addCompany(ref: BoardRef | { ats: "jsonld"; token: string }, name: string, addedBy: string | null, extra: { careersUrl?: string | null; platform?: string | null } = {}) {
  const [row] = await db
    .insert(companies)
    .values({
      ats: ref.ats,
      token: ref.token,
      name: prettyCompanyName(name),
      addedBy,
      nextFetchAt: new Date(),
      careersUrl: extra.careersUrl ?? null,
      platform: extra.platform ?? null,
      // Career pages are full HTML fetches; every 6 hours is polite and fresh enough.
      pollMinutes: ref.ats === "jsonld" ? 360 : 60,
    })
    .onConflictDoUpdate({ target: [companies.ats, companies.token], set: { active: true } })
    .returning();
  return row!;
}

/**
 * Open jobs students see that AI hasn't read yet, newest first. Boards that answer "not modified" are
 * skipped whole, so without this a job stored while AI was off or failing would never be read.
 */
export async function jobsToExtract(limit = 40): Promise<string[]> {
  const rows = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(isNull(jobs.closedAt), eq(jobs.hidden, false), eq(jobs.isIndia, true), eq(jobs.isTech, true), eq(jobs.isEntry, true), sql`${jobs.structuredHash} is distinct from ${jobs.rawHash}`))
    .orderBy(desc(jobs.firstSeenAt))
    .limit(limit);
  return rows.map((r) => r.id);
}

export async function companiesDue(limit = 50) {
  return db
    .select({ id: companies.id })
    .from(companies)
    .where(and(eq(companies.active, true), sql`${companies.nextFetchAt} <= now()`))
    .orderBy(companies.nextFetchAt)
    .limit(limit);
}

export async function jobsByIds(ids: string[]) {
  return ids.length ? db.select().from(jobs).where(inArray(jobs.id, ids)) : [];
}
