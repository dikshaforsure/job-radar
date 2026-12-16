import { eq, or, sql } from "drizzle-orm";
import { detectFromUrl } from "@jobradar/ats";
import { db } from "../db/client.js";
import { jobs } from "../db/schema.js";

// Query parameters that only say where a click came from. Everything else (?job=2, ?gh_jid=…) can identify the posting.
const TRACKING = /^(utm_.*|gh_src|source|src|ref|referrer|lever-source|lever-origin|trk|fbclid|gclid)$/i;

/** host + path without the trailing /apply, lowercased: what the SQL pre-filter compares. */
const bare = (u: string) => {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/(apply|application)\/?$/, "").replace(/\/$/, "")}`.toLowerCase();
  } catch {
    return u.toLowerCase();
  }
};

/** bare() plus the identifying query parameters, sorted, so two postings that differ only by ?job= stay apart. */
export const urlKey = (u: string) => {
  try {
    const x = new URL(u);
    const q = [...x.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
    return q.length ? `${bare(u)}?${q.map(([k, v]) => `${k.toLowerCase()}=${v}`).join("&")}` : bare(u);
  } catch {
    return u.toLowerCase();
  }
};

/** Find the tracked job behind an apply-form or posting URL (ATS id first, then the URL itself). */
export async function findJobByUrl(url: string) {
  const d = detectFromUrl(url);
  if (d.board && d.postingId) {
    const [row] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.dedupeKey, `${d.board.ats}:${d.board.token.toLowerCase()}:${d.postingId}`)).limit(1);
    if (row) return row.id;
  }
  const key = bare(url);
  const norm = (col: typeof jobs.url | typeof jobs.applyUrl) =>
    sql`lower(regexp_replace(regexp_replace(regexp_replace(split_part(split_part(${col}, '?', 1), '#', 1), '^https?://(www\\.)?', ''), '/(apply|application)/?$', ''), '/$', ''))`;
  // SQL narrows by host and path; the exact match, query included, is decided here.
  const rows = await db
    .select({ id: jobs.id, url: jobs.url, applyUrl: jobs.applyUrl })
    .from(jobs)
    .where(or(sql`${norm(jobs.applyUrl)} = ${key}`, sql`${norm(jobs.url)} = ${key}`))
    .limit(50);
  const want = urlKey(url);
  return rows.find((r) => urlKey(r.applyUrl) === want || urlKey(r.url) === want)?.id ?? null;
}
