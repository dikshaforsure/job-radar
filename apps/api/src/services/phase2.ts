import { and, asc, eq, gte, inArray, isNull, isNotNull, ne, sql } from "drizzle-orm";
import { marketInsights, responsiveness, type Insights, type OutcomeRow } from "@jobradar/shared";
import { env } from "../config.js";
import { db } from "../db/client.js";
import {
  answerBank,
  applicationEvents,
  applications,
  applyQueue,
  byokKeys,
  companyStats,
  drives,
  inboundEmails,
  interactions,
  jobs,
  profiles,
  referralProfiles,
  referralRequests,
  reminders,
  resumeVersions,
  user,
} from "../db/schema.js";
import { logger } from "../lib/logger.js";

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(private|pvt|limited|ltd|inc|llc|technologies|technology|india)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "company";

// ---------------------------------------------------------------- responsiveness index
const REPLY_KINDS = ["rejection", "assessment", "interview", "offer"];

/**
 * Nightly. Only users who have forwarded at least one email count: for them, "no email" really
 * means "no reply". Everyone else's silence could just mean they never set up forwarding.
 */
export async function computeCompanyStats(now = new Date()) {
  const forwarding = db.selectDistinct({ userId: inboundEmails.userId }).from(inboundEmails);
  const rows = await db
    .select({
      userId: applications.userId,
      companyName: applications.companyName,
      appliedAt: applications.appliedAt,
      // Spelled out with table names: Drizzle renders bare column names inside a select-list subquery,
      // and a bare "id" there would bind to inbound_emails.id, so no reply would ever match.
      firstReplyAt: sql<Date | null>`(select min(ie.received_at) from inbound_emails ie where ie.application_id = "applications"."id" and ie.kind in (${sql.join(REPLY_KINDS.map((k) => sql`${k}`), sql`, `)}))`,
    })
    .from(applications)
    .where(and(isNotNull(applications.appliedAt), ne(applications.status, "saved"), inArray(applications.userId, forwarding)));

  const byCompany = new Map<string, { name: string; rows: OutcomeRow[] }>();
  for (const r of rows) {
    const slug = slugify(r.companyName);
    const g = byCompany.get(slug) ?? { name: r.companyName, rows: [] };
    g.rows.push({ userId: r.userId, appliedAt: new Date(r.appliedAt!), firstReplyAt: r.firstReplyAt ? new Date(r.firstReplyAt) : null });
    byCompany.set(slug, g);
  }
  const open = await db
    .select({ name: jobs.companyName, n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(and(isNull(jobs.closedAt), ne(jobs.source, "adzuna"), eq(jobs.hidden, false), eq(jobs.isIndia, true)))
    .groupBy(jobs.companyName);
  const openBySlug = new Map<string, number>();
  for (const o of open) openBySlug.set(slugify(o.name), (openBySlug.get(slugify(o.name)) ?? 0) + o.n);

  let written = 0;
  for (const [slug, g] of byCompany) {
    const r = responsiveness(g.rows, now);
    const values = {
      name: g.name,
      applications: r.applications,
      users: r.users,
      replied: r.replied,
      replyRate: r.replyRate == null ? null : Math.round(r.replyRate * 100),
      ghostRate: r.ghostRate == null ? null : Math.round(r.ghostRate * 100),
      medianReplyDays10: r.medianDaysToReply == null ? null : Math.round(r.medianDaysToReply * 10),
      publishable: r.publishable,
      openJobs: openBySlug.get(slug) ?? 0,
      computedAt: now,
    };
    await db.insert(companyStats).values({ slug, ...values }).onConflictDoUpdate({ target: companyStats.slug, set: values });
    written++;
  }
  logger.info({ companies: written }, "company stats computed");
  return written;
}

// ---------------------------------------------------------------- market insights
let insightsCache: { at: number; data: Insights & { generatedAt: string } } | null = null;

export async function getInsights() {
  if (insightsCache && Date.now() - insightsCache.at < 60 * 60_000) return insightsCache.data;
  const rows = await db
    .select({ structured: jobs.structured })
    .from(jobs)
    .where(and(isNull(jobs.closedAt), ne(jobs.source, "adzuna"), eq(jobs.hidden, false), eq(jobs.isIndia, true), eq(jobs.isTech, true), eq(jobs.isEntry, true), gte(jobs.firstSeenAt, new Date(Date.now() - 60 * 864e5))))
    .limit(10000);
  const data = {
    ...marketInsights(rows.map((r) => ({ structured: r.structured, city: r.structured.locations.find((l) => l.city)?.city ?? null }))),
    generatedAt: new Date().toISOString(),
  };
  insightsCache = { at: Date.now(), data };
  return data;
}

// ---------------------------------------------------------------- calendar (.ics)
const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Lines longer than 75 octets are folded (RFC 5545 §3.1). */
const fold = (line: string) => {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut)) > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
};
const ymd = (d: string) => d.replace(/-/g, "");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export interface CalEvent {
  uid: string;
  date: string; // YYYY-MM-DD, all-day
  title: string;
  description: string;
  url?: string | null;
}

export function buildIcs(events: CalEvent[], now = new Date()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Job Radar//Deadlines//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Job Radar", "X-WR-TIMEZONE:Asia/Kolkata"];
  for (const e of events) {
    const next = new Date(`${e.date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@jobradar`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${ymd(e.date)}`,
      `DTEND;VALUE=DATE:${ymd(next.toISOString().slice(0, 10))}`,
      `SUMMARY:${icsEscape(e.title)}`,
      `DESCRIPTION:${icsEscape(e.description)}`,
      ...(e.url ? [`URL:${e.url}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export async function calendarEvents(userId: string): Promise<CalEvent[]> {
  const today = new Date().toISOString().slice(0, 10);
  const base = env.PUBLIC_URL.replace(/\/$/, "");
  const events: CalEvent[] = [];
  // Deadlines of jobs you saved or are preparing.
  const saved = await db
    .select({ id: jobs.id, title: jobs.title, company: jobs.companyName, deadline: jobs.deadline, url: jobs.applyUrl })
    .from(jobs)
    .where(
      and(
        isNotNull(jobs.deadline),
        isNull(jobs.closedAt),
        sql`${jobs.id} in (select ${interactions.jobId} from ${interactions} where ${interactions.userId} = ${userId} and ${interactions.type} = 'save'
             union select ${applyQueue.jobId} from ${applyQueue} where ${applyQueue.userId} = ${userId} and ${applyQueue.status} in ('preparing', 'ready'))`,
      ),
    );
  for (const j of saved)
    if (j.deadline && /^\d{4}-\d{2}-\d{2}$/.test(j.deadline) && j.deadline >= today)
      events.push({ uid: `deadline-${j.id}`, date: j.deadline, title: `Apply by today: ${j.title}, ${j.company}`, description: `Last day to apply, as stated in the posting.\n${base}/jobs/${j.id}`, url: j.url });
  // Follow-up reminders.
  const due = await db
    .select({ id: reminders.id, kind: reminders.kind, dueAt: reminders.dueAt, title: applications.title, company: applications.companyName })
    .from(reminders)
    .innerJoin(applications, eq(applications.id, reminders.applicationId))
    .where(and(eq(reminders.userId, userId), isNull(reminders.sentAt), isNull(reminders.dismissedAt)));
  for (const r of due)
    events.push({ uid: `reminder-${r.id}`, date: r.dueAt.toISOString().slice(0, 10), title: `Follow up: ${r.title}, ${r.company}`, description: `${r.kind === "follow_up_5" ? "5" : "10"} days since you applied with no reply. Draft it from your board.\n${base}/board`, url: `${base}/board` });
  // Fresher drives closing that are open to your batch.
  const [p] = await db.select({ data: profiles.data }).from(profiles).where(eq(profiles.userId, userId)).limit(1);
  const batch = p?.data.education.batch ?? null;
  const ds = await db.select().from(drives).where(and(isNotNull(drives.registrationCloses), gte(drives.registrationCloses, today))).orderBy(asc(drives.registrationCloses));
  for (const d of ds)
    if (!d.batches.length || (batch != null && d.batches.includes(batch)))
      events.push({ uid: `drive-${d.id}`, date: d.registrationCloses!, title: `Registration closes: ${d.companyName} ${d.title}`, description: `${d.eligibility}\n${d.officialUrl}`, url: d.officialUrl });
  return events;
}

// ---------------------------------------------------------------- privacy
/** Everything stored about one user, as one JSON document. Secrets (token hashes, encrypted keys) are left out. */
export async function exportUserData(userId: string) {
  const [u] = await db.select({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt }).from(user).where(eq(user.id, userId));
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  const [byok] = await db.select({ last4: byokKeys.last4, createdAt: byokKeys.createdAt }).from(byokKeys).where(eq(byokKeys.userId, userId));
  return {
    exportedAt: new Date().toISOString(),
    account: u ?? null,
    profile: profile ?? null,
    applications: await db.select().from(applications).where(eq(applications.userId, userId)),
    applicationEvents: await db.select().from(applicationEvents).where(eq(applicationEvents.userId, userId)),
    interactions: await db.select().from(interactions).where(eq(interactions.userId, userId)),
    answers: await db.select().from(answerBank).where(eq(answerBank.userId, userId)),
    resumeVersions: await db.select().from(resumeVersions).where(eq(resumeVersions.userId, userId)),
    applyQueue: await db.select().from(applyQueue).where(eq(applyQueue.userId, userId)),
    inboundEmails: await db.select().from(inboundEmails).where(eq(inboundEmails.userId, userId)),
    reminders: await db.select().from(reminders).where(eq(reminders.userId, userId)),
    referralProfile: (await db.select().from(referralProfiles).where(eq(referralProfiles.userId, userId)))[0] ?? null,
    referralRequestsSent: await db.select().from(referralRequests).where(eq(referralRequests.fromUserId, userId)),
    referralRequestsReceived: await db.select().from(referralRequests).where(eq(referralRequests.toUserId, userId)),
    ownAiKey: byok ? { last4: byok.last4, addedAt: byok.createdAt } : null,
  };
}

/** Deletes the account; every user table cascades from `user`. */
export async function deleteUser(userId: string) {
  await db.delete(user).where(eq(user.id, userId));
}
