import { detectBoardsInHtml, detectFromUrl, fetchBoard, parseJsonLdJobs } from "@jobradar/ats";
import { HttpError } from "../lib/http.js";
import { safeFetchText, UnsafeUrlError } from "../lib/safeFetch.js";
import { addCompany, dedupeKeyFor, upsertPostings } from "./jobs.js";
import { db } from "../db/client.js";
import { jobs } from "../db/schema.js";
import { eq } from "drizzle-orm";

export interface ResolveResult {
  jobId: string | null;
  /** Boards discovered along the way; they are now tracked for everyone. */
  companiesAdded: string[];
  message: string;
}

/**
 * Turn any pasted apply link into a job in the database. Known ATS links go straight to the
 * official feed (fixed, trusted hosts). Anything else is fetched through the SSRF-safe fetcher
 * and read for schema.org JobPosting data or embedded ATS boards.
 */
export async function resolveLink(url: string, userId: string | null): Promise<ResolveResult> {
  const d = detectFromUrl(url);
  if (d.kind === "google_form") {
    throw new HttpError(422, "Google Forms can't be read automatically yet. Add it to your board as an external application instead.", "google_form");
  }

  if (d.board) {
    const res = await fetchBoard(d.board);
    if (res.status !== "ok") throw new HttpError(422, "That job board couldn't be read. The link may be expired.", "board_unreadable");
    const company = await addCompany(d.board, res.postings[0]?.companyName ?? d.board.token, userId);
    const { ids } = await upsertPostings(res.postings, { companyId: company.id, companyName: company.name, boardToken: d.board.token, addedBy: userId });
    let jobId: string | null = null;
    if (d.postingId) {
      const posting = res.postings.find((p) => p.externalId === d.postingId);
      if (posting) {
        const [row] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.dedupeKey, dedupeKeyFor(posting, d.board.token))).limit(1);
        jobId = row?.id ?? null;
      }
    }
    return {
      jobId,
      companiesAdded: [company.name],
      message: jobId
        ? "Added from the company's official job board."
        : `This posting is no longer listed, but ${company.name}'s ${ids.length} open roles are now tracked.`,
    };
  }

  let page;
  try {
    page = await safeFetchText(url);
  } catch (e) {
    if (e instanceof UnsafeUrlError) throw new HttpError(400, e.message, "unsafe_url");
    throw new HttpError(422, "That page couldn't be loaded.", "fetch_failed");
  }
  if (page.status >= 400) throw new HttpError(422, `That page returned an error (${page.status}).`, "fetch_failed");

  // A Greenhouse gh_jid link on a company's own site: the page usually embeds the board.
  const embedded = detectBoardsInHtml(page.body);
  const postings = parseJsonLdJobs(page.body, page.finalUrl);
  const added: string[] = [];
  for (const ref of embedded.slice(0, 3)) {
    const res = await fetchBoard(ref);
    if (res.status !== "ok" || !res.postings.length) continue;
    const company = await addCompany(ref, res.postings[0]?.companyName ?? ref.token, userId);
    await upsertPostings(res.postings, { companyId: company.id, companyName: company.name, boardToken: ref.token, addedBy: userId });
    added.push(company.name);
  }

  if (postings.length) {
    const host = new URL(page.finalUrl).hostname.replace(/^www\./, "");
    const { ids } = await upsertPostings(postings.slice(0, 50), { companyId: null, companyName: postings[0]?.companyName ?? host, boardToken: null, addedBy: userId });
    return { jobId: postings.length === 1 ? (ids[0] ?? null) : null, companiesAdded: added, message: postings.length === 1 ? "Read the job from the page's structured data." : `Found ${postings.length} jobs on that page.` };
  }
  if (added.length) return { jobId: null, companiesAdded: added, message: `Found ${added.join(", ")}'s job board; its roles are now tracked.` };
  throw new HttpError(422, "No job details were found on that page. You can still add it to your board by hand.", "no_job_found");
}
