import { Router } from "express";
import rateLimit from "express-rate-limit";
import { and, asc, count, desc, eq, gte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { byokKeys, companyStats, connections, jobs, profiles, referralProfiles, referralRequests, user } from "../db/schema.js";
import { byokEnabled, saveUserKey } from "../lib/byok.js";
import { handler, HttpError, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";
import { getConnection, randomToken, sha256 } from "../services/apply.js";
import { buildIcs, calendarEvents, deleteUser, exportUserData, getInsights, slugify } from "../services/phase2.js";

const uid = (req: unknown) => (req as AuthedRequest).userId;

// ================================================================ public: insights and responsiveness
export const phase2PublicRouter = Router();

phase2PublicRouter.get(
  "/insights",
  handler(async (_req, res) => {
    res.setHeader("cache-control", "public, max-age=1800, stale-while-revalidate=3600");
    res.json(await getInsights());
  }),
);

const publicStat = (s: typeof companyStats.$inferSelect) => ({
  slug: s.slug,
  name: s.name,
  applications: s.applications,
  users: s.users,
  replyRate: s.replyRate,
  ghostRate: s.ghostRate,
  medianReplyDays: s.medianReplyDays10 == null ? null : s.medianReplyDays10 / 10,
  openJobs: s.openJobs,
  computedAt: s.computedAt,
});

phase2PublicRouter.get(
  "/companies",
  handler(async (_req, res) => {
    const rows = await db.select().from(companyStats).where(eq(companyStats.publishable, true)).orderBy(asc(companyStats.ghostRate), desc(companyStats.applications)).limit(200);
    res.setHeader("cache-control", "public, max-age=1800");
    res.json({ items: rows.map(publicStat) });
  }),
);

phase2PublicRouter.get(
  "/companies/:slug",
  handler(async (req, res) => {
    const slug = parse(z.string().regex(/^[a-z0-9-]{1,80}$/), req.params.slug);
    const [row] = await db.select().from(companyStats).where(eq(companyStats.slug, slug)).limit(1);
    // Below the threshold we say how much data there is, never the rates: a few users' outcomes would be identifiable.
    if (!row) throw new HttpError(404, "No data for this company yet.", "not_found");
    res.setHeader("cache-control", "public, max-age=1800");
    res.json(row.publishable ? { publishable: true, ...publicStat(row) } : { publishable: false, slug: row.slug, name: row.name, openJobs: row.openJobs });
  }),
);

// ================================================================ calendar feed (no session: the token is the credential)
export const calendarRouter = Router();
calendarRouter.use(rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false }));
calendarRouter.get(
  "/:file",
  handler(async (req, res) => {
    const token = String(req.params.file).replace(/\.ics$/, "");
    if (!/^jrc_[A-Za-z0-9_-]{20,80}$/.test(token)) throw new HttpError(404, "Not found.", "not_found");
    const [c] = await db.select({ userId: connections.userId }).from(connections).where(eq(connections.calendarTokenHash, sha256(token))).limit(1);
    if (!c) throw new HttpError(404, "Not found.", "not_found");
    res.setHeader("content-type", "text/calendar; charset=utf-8");
    res.setHeader("cache-control", "private, max-age=900");
    res.send(buildIcs(await calendarEvents(c.userId)));
  }),
);

// ================================================================ signed-in: calendar token, BYOK, privacy
export const accountRouter = Router();

accountRouter.get(
  "/",
  handler(async (req, res) => {
    const c = await getConnection(uid(req));
    const [k] = await db.select({ last4: byokKeys.last4, createdAt: byokKeys.createdAt, lastUsedAt: byokKeys.lastUsedAt }).from(byokKeys).where(eq(byokKeys.userId, uid(req)));
    res.json({ calendar: Boolean(c.calendarTokenHash), byok: { available: byokEnabled(), key: k ?? null } });
  }),
);

accountRouter.post(
  "/calendar",
  handler(async (req, res) => {
    await getConnection(uid(req));
    const token = `jrc_${randomToken(24)}`;
    await db.update(connections).set({ calendarTokenHash: sha256(token) }).where(eq(connections.userId, uid(req)));
    res.status(201).json({ url: `${env.PUBLIC_URL.replace(/\/$/, "")}/cal/${token}.ics` });
  }),
);

accountRouter.delete(
  "/calendar",
  handler(async (req, res) => {
    await db.update(connections).set({ calendarTokenHash: null }).where(eq(connections.userId, uid(req)));
    res.status(204).end();
  }),
);

accountRouter.put(
  "/byok",
  handler(async (req, res) => {
    if (!byokEnabled()) throw new HttpError(503, "Own keys aren't enabled on this server.", "byok_disabled");
    const { apiKey } = parse(z.object({ apiKey: z.string().trim().regex(/^AIza[0-9A-Za-z_-]{30,60}$/, "That doesn't look like a Gemini API key (it starts with AIza).") }), req.body);
    res.json(await saveUserKey(uid(req), apiKey));
  }),
);

accountRouter.delete(
  "/byok",
  handler(async (req, res) => {
    await db.delete(byokKeys).where(eq(byokKeys.userId, uid(req)));
    res.status(204).end();
  }),
);

accountRouter.get(
  "/export",
  handler(async (req, res) => {
    res.setHeader("content-disposition", `attachment; filename="job-radar-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.setHeader("cache-control", "no-store");
    res.json(await exportUserData(uid(req)));
  }),
);

accountRouter.delete(
  "/",
  handler(async (req, res) => {
    parse(z.object({ confirm: z.literal("delete my account") }), req.body);
    await deleteUser(uid(req));
    res.status(204).end();
  }),
);

// ================================================================ alumni referrals
export const referralsRouter = Router();
const MAX_PENDING = 5;
const COMPANY_COOLDOWN_DAYS = 30;

const institutionOf = async (userId: string) => {
  const [p] = await db.select({ data: profiles.data }).from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return p?.data.education.institution?.trim().toLowerCase() || null;
};

referralsRouter.get(
  "/",
  handler(async (req, res) => {
    const me = uid(req);
    const [mine] = await db.select().from(referralProfiles).where(eq(referralProfiles.userId, me));
    const incoming = await db
      .select({ id: referralRequests.id, jobTitle: referralRequests.jobTitle, jobUrl: referralRequests.jobUrl, note: referralRequests.note, status: referralRequests.status, createdAt: referralRequests.createdAt, fromName: user.name, fromEmail: user.email, fromProfile: profiles.data })
      .from(referralRequests)
      .innerJoin(user, eq(user.id, referralRequests.fromUserId))
      .leftJoin(profiles, eq(profiles.userId, referralRequests.fromUserId))
      .where(and(eq(referralRequests.toUserId, me), ne(referralRequests.status, "reported")))
      .orderBy(desc(referralRequests.createdAt))
      .limit(50);
    const outgoing = await db
      .select({ id: referralRequests.id, jobTitle: referralRequests.jobTitle, companySlug: referralRequests.companySlug, status: referralRequests.status, createdAt: referralRequests.createdAt, answeredAt: referralRequests.answeredAt })
      .from(referralRequests)
      .where(eq(referralRequests.fromUserId, me))
      .orderBy(desc(referralRequests.createdAt))
      .limit(50);
    res.json({
      me: mine ?? null,
      // The referrer sees what they need to refer: name, contact, batch and the job. Never the requester's other applications.
      incoming: incoming.map(({ fromProfile, ...r }) => ({
        ...r,
        fromEmail: fromProfile?.contact?.email ?? r.fromEmail,
        fromBatch: fromProfile?.education.batch ?? null,
        fromDegree: [fromProfile?.education.degree, fromProfile?.education.branch].filter(Boolean).join(", ") || null,
      })),
      outgoing: outgoing.map((o) => (o.status === "reported" ? { ...o, status: "declined" as const } : o)),
    });
  }),
);

referralsRouter.put(
  "/me",
  handler(async (req, res) => {
    const b = parse(z.object({ companyName: z.string().trim().min(2).max(120), role: z.string().trim().max(120).default(""), open: z.boolean().default(true) }), req.body);
    if (!(await institutionOf(uid(req)))) throw new HttpError(422, "Add your college to your profile first: requests only come from your own college.", "no_institution");
    const values = { ...b, companySlug: slugify(b.companyName) };
    const [row] = await db.insert(referralProfiles).values({ userId: uid(req), ...values }).onConflictDoUpdate({ target: referralProfiles.userId, set: values }).returning();
    res.json(row);
  }),
);

referralsRouter.delete(
  "/me",
  handler(async (req, res) => {
    await db.delete(referralProfiles).where(eq(referralProfiles.userId, uid(req)));
    res.status(204).end();
  }),
);

/** How many people from your college take requests at this job's company. Names stay private until they answer. */
referralsRouter.get(
  "/available/:jobId",
  handler(async (req, res) => {
    const jobId = parse(z.string().uuid(), req.params.jobId);
    const [job] = await db.select({ companyName: jobs.companyName }).from(jobs).where(eq(jobs.id, jobId)).limit(1);
    if (!job) throw new HttpError(404, "Job not found.", "not_found");
    const inst = await institutionOf(uid(req));
    if (!inst) return void res.json({ count: 0, reason: "no_institution" });
    const [r] = await db
      .select({ n: count() })
      .from(referralProfiles)
      .innerJoin(profiles, eq(profiles.userId, referralProfiles.userId))
      .where(and(eq(referralProfiles.companySlug, slugify(job.companyName)), eq(referralProfiles.open, true), ne(referralProfiles.userId, uid(req)), sql`lower(trim(${profiles.data}->'education'->>'institution')) = ${inst}`));
    res.json({ count: r?.n ?? 0, reason: null });
  }),
);

referralsRouter.post(
  "/requests",
  handler(async (req, res) => {
    const me = uid(req);
    const b = parse(z.object({ jobId: z.string().uuid(), note: z.string().trim().min(20).max(600) }), req.body);
    const [job] = await db.select({ id: jobs.id, title: jobs.title, companyName: jobs.companyName, url: jobs.applyUrl }).from(jobs).where(eq(jobs.id, b.jobId)).limit(1);
    if (!job) throw new HttpError(404, "Job not found.", "not_found");
    const slug = slugify(job.companyName);
    const inst = await institutionOf(me);
    if (!inst) throw new HttpError(422, "Add your college to your profile first.", "no_institution");

    const since = new Date(Date.now() - COMPANY_COOLDOWN_DAYS * 864e5);
    const [pending] = await db.select({ n: count() }).from(referralRequests).where(and(eq(referralRequests.fromUserId, me), eq(referralRequests.status, "pending")));
    if ((pending?.n ?? 0) >= MAX_PENDING) throw new HttpError(429, `You have ${MAX_PENDING} requests waiting for an answer. Wait for one before asking again.`, "too_many_pending");
    const [recent] = await db.select({ n: count() }).from(referralRequests).where(and(eq(referralRequests.fromUserId, me), eq(referralRequests.companySlug, slug), gte(referralRequests.createdAt, since)));
    if ((recent?.n ?? 0) > 0) throw new HttpError(429, `You asked someone at ${job.companyName} in the last ${COMPANY_COOLDOWN_DAYS} days. One request per company per month.`, "company_cooldown");

    // The referrer with the fewest open requests gets it, so nobody is flooded.
    const [to] = await db
      .select({ userId: referralProfiles.userId })
      .from(referralProfiles)
      .innerJoin(profiles, eq(profiles.userId, referralProfiles.userId))
      .where(and(eq(referralProfiles.companySlug, slug), eq(referralProfiles.open, true), ne(referralProfiles.userId, me), sql`lower(trim(${profiles.data}->'education'->>'institution')) = ${inst}`))
      // Table names spelled out: see computeCompanyStats for why bare names in a subquery are unsafe.
      .orderBy(sql`(select count(*) from referral_requests rr where rr.to_user_id = "referral_profiles"."user_id" and rr.status = 'pending')`, asc(referralProfiles.createdAt))
      .limit(1);
    if (!to) throw new HttpError(404, `Nobody from your college takes requests at ${job.companyName} yet.`, "no_referrer");
    const [row] = await db.insert(referralRequests).values({ fromUserId: me, toUserId: to.userId, jobId: job.id, jobUrl: job.url, jobTitle: job.title, companySlug: slug, note: b.note }).returning({ id: referralRequests.id });
    res.status(201).json({ id: row!.id });
  }),
);

referralsRouter.post(
  "/requests/:id/answer",
  handler(async (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { status } = parse(z.object({ status: z.enum(["referred", "declined", "reported"]) }), req.body);
    const [row] = await db
      .update(referralRequests)
      .set({ status, answeredAt: new Date() })
      .where(and(eq(referralRequests.id, id), eq(referralRequests.toUserId, uid(req)), eq(referralRequests.status, "pending")))
      .returning({ id: referralRequests.id });
    if (!row) throw new HttpError(404, "Request not found or already answered.", "not_found");
    res.status(204).end();
  }),
);
