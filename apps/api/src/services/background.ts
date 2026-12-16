import { and, eq, isNull, lte, lt, sql } from "drizzle-orm";
import type { NormalizedPosting } from "@jobradar/ats";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { applications, connections, inboundEmails, reminders, user } from "../db/schema.js";
import { logger } from "../lib/logger.js";
import { sendEmail } from "./digest.js";
import { upsertPostings } from "./jobs.js";
import { sendTelegram } from "./notify.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Follow-up reminders (day 5 and day 10). Sent only while the application is still "applied"
 * with no newer signal; otherwise they quietly expire.
 */
export async function sendDueReminders(now = new Date()) {
  const due = await db
    .select({ r: reminders, status: applications.status, lastSignalAt: applications.lastSignalAt, appliedAt: applications.appliedAt, title: applications.title, companyName: applications.companyName, email: user.email, chatId: connections.telegramChatId })
    .from(reminders)
    .innerJoin(applications, eq(applications.id, reminders.applicationId))
    .innerJoin(user, eq(user.id, reminders.userId))
    .leftJoin(connections, eq(connections.userId, reminders.userId))
    .where(and(isNull(reminders.sentAt), isNull(reminders.dismissedAt), lte(reminders.dueAt, now)))
    .limit(500);
  let sent = 0;
  let expired = 0;
  for (const d of due) {
    const heardBack = d.lastSignalAt && d.appliedAt && d.lastSignalAt.getTime() > d.appliedAt.getTime() + 60_000;
    if (d.status !== "applied" || heardBack) {
      await db.update(reminders).set({ dismissedAt: now }).where(eq(reminders.id, d.r.id));
      expired++;
      continue;
    }
    const days = d.r.kind === "follow_up_5" ? 5 : 10;
    const text = `No reply from ${d.companyName} about ${d.title} after ${days} days. A short follow-up is reasonable now. Job Radar has a draft ready: ${env.PUBLIC_URL}/board`;
    const viaTg = d.chatId ? await sendTelegram(d.chatId, text) : false;
    const viaMail = env.RESEND_API_KEY ? await sendEmail(d.email, `Follow up with ${d.companyName}?`, `<p>${esc(text)}</p>`) : false;
    // Mark sent even when no channel is configured: the board shows due reminders either way.
    await db.update(reminders).set({ sentAt: now }).where(eq(reminders.id, d.r.id));
    if (viaTg || viaMail) sent++;
  }
  return { due: due.length, sent, expired };
}

/** Email bodies are kept 30 days so the user can check evidence; only the classification stays after. */
export async function purgeOldEmailBodies(now = new Date()) {
  const r = await db
    .update(inboundEmails)
    .set({ body: null })
    .where(and(lt(inboundEmails.receivedAt, new Date(now.getTime() - 30 * 864e5)), sql`${inboundEmails.body} is not null`))
    .returning({ id: inboundEmails.id });
  return { purged: r.length };
}

// ---------------------------------------------------------------- Adzuna (licensed partner feed)
interface AdzunaJob {
  id: string;
  title: string;
  description: string;
  redirect_url: string;
  created: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  contract_time?: string;
  category?: { label?: string };
}

const ADZUNA_QUERIES = ["software engineer fresher", "graduate software developer", "software intern", "junior developer", "data analyst fresher"];

export function normalizeAdzuna(results: AdzunaJob[]): NormalizedPosting[] {
  const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return results.map((j) => ({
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

/** Runs only when ADZUNA_APP_ID and ADZUNA_APP_KEY are set. Jobs are labelled "Partner". */
export async function ingestAdzuna(fetchImpl: typeof fetch = fetch) {
  if (!env.ADZUNA_APP_ID || !env.ADZUNA_APP_KEY) return { skipped: true, stored: 0 };
  let stored = 0;
  for (const what of ADZUNA_QUERIES) {
    const u = new URL("https://api.adzuna.com/v1/api/jobs/in/search/1");
    u.search = new URLSearchParams({ app_id: env.ADZUNA_APP_ID, app_key: env.ADZUNA_APP_KEY, what, results_per_page: "50", max_days_old: "7", "content-type": "application/json" }).toString();
    try {
      const res = await fetchImpl(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        logger.warn({ status: res.status, what }, "adzuna query failed");
        continue;
      }
      const data = (await res.json()) as { results?: AdzunaJob[] };
      const postings = normalizeAdzuna(data.results ?? []);
      // Each company is stored under its own name; Adzuna isn't a company board.
      for (const p of postings) {
        const r = await upsertPostings([p], { companyId: null, companyName: p.companyName ?? "Unknown", boardToken: "adzuna", trust: "partner" });
        stored += r.ids.length;
      }
    } catch (e) {
      logger.warn({ err: (e as Error).message, what }, "adzuna query failed");
    }
  }
  return { skipped: false, stored };
}
