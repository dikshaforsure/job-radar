import { Router } from "express";
import rateLimit from "express-rate-limit";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { DismissReason, evaluateEligibility, prepPack, scoreJob } from "@jobradar/shared";
import { db } from "../db/client.js";
import { applications, interactions, jobs } from "../db/schema.js";
import { handler, HttpError, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";
import { buildFeed, invalidateUserFeed } from "../services/feed.js";
import { fitCheck } from "../services/fitcheck.js";
import { resolveLink } from "../services/resolver.js";
import { getProfile } from "./profile.js";

const FeedQuery = z.object({
  bucket: z.enum(["strong", "stretch", "all"]).optional(),
  eligibleOnly: z.coerce.boolean().optional(),
  freshOnly: z.coerce.boolean().optional(),
  jobType: z.enum(["internship", "full_time"]).optional(),
  mode: z.enum(["onsite", "hybrid", "remote"]).optional(),
  city: z.string().max(60).optional(),
  skill: z.string().max(60).optional(),
  minPay: z.coerce.number().min(0).optional(),
  q: z.string().max(80).optional(),
  employerType: z.enum(["it_services", "gcc_mnc", "big_tech", "public_enterprise", "unicorn", "growth_startup", "early_startup", "other"]).optional(),
  page: z.coerce.number().int().min(1).max(100).optional(),
});

const userKey = (req: Express.Request) => (req as AuthedRequest).userId;
const resolveLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, keyGenerator: userKey, standardHeaders: "draft-8", legacyHeaders: false });
const fitLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, keyGenerator: userKey, standardHeaders: "draft-8", legacyHeaders: false });

async function requireProfile(userId: string) {
  const p = await getProfile(userId);
  if (!p) throw new HttpError(409, "Set up your profile first.", "no_profile");
  return p.data;
}

export const jobsRouter = Router();

jobsRouter.get(
  "/feed",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const profile = await requireProfile(userId);
    const q = parse(FeedQuery, req.query);
    res.json(await buildFeed(userId, profile, q));
  }),
);

/** Jobs the user bookmarked and hasn't tracked as an application yet. */
jobsRouter.get(
  "/saved",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const rows = await db
      .select({ id: jobs.id, title: jobs.title, companyName: jobs.companyName, applyUrl: jobs.applyUrl, closedAt: jobs.closedAt, source: jobs.source, savedAt: interactions.createdAt })
      .from(interactions)
      .innerJoin(jobs, eq(jobs.id, interactions.jobId))
      .leftJoin(applications, and(eq(applications.jobId, jobs.id), eq(applications.userId, userId)))
      .where(and(eq(interactions.userId, userId), eq(interactions.type, "save"), isNull(applications.id)))
      .orderBy(desc(interactions.createdAt));
    res.json({ items: rows });
  }),
);

jobsRouter.post(
  "/resolve",
  resolveLimit,
  handler(async (req, res) => {
    const { url } = parse(z.object({ url: z.string().url().max(2000) }), req.body);
    res.json(await resolveLink(url, (req as AuthedRequest).userId));
  }),
);

jobsRouter.get(
  "/:id",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const id = parse(z.string().uuid(), req.params.id);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!job) throw new HttpError(404, "Job not found.", "not_found");
    const profileRow = await getProfile(userId);
    const mine = await db.select({ type: interactions.type, reason: interactions.reason }).from(interactions).where(and(eq(interactions.userId, userId), eq(interactions.jobId, id)));
    const [app] = await db.select({ id: applications.id, status: applications.status }).from(applications).where(and(eq(applications.userId, userId), eq(applications.jobId, id))).limit(1);
    res.json({
      job: { ...job, rawHash: undefined, structuredHash: undefined },
      eligibility: profileRow ? evaluateEligibility(profileRow.data, job.structured) : null,
      score: profileRow ? scoreJob(profileRow.data, { title: job.title, structured: job.structured, firstSeenAt: job.firstSeenAt }) : null,
      prep: prepPack(job.structured, { title: job.title, profileSkills: profileRow?.data.skills.map((s) => s.name) }),
      saved: mine.some((m) => m.type === "save"),
      dismissed: mine.find((m) => m.type === "dismiss")?.reason ?? null,
      application: app ?? null,
    });
  }),
);

jobsRouter.post(
  "/:id/fit-check",
  fitLimit,
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const id = parse(z.string().uuid(), req.params.id);
    const profile = await requireProfile(userId);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!job) throw new HttpError(404, "Job not found.", "not_found");
    res.json(await fitCheck(profile, job, userId));
  }),
);

jobsRouter.put(
  "/:id/save",
  handler(async (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    await db.insert(interactions).values({ userId: (req as AuthedRequest).userId, jobId: id, type: "save" }).onConflictDoNothing();
    invalidateUserFeed((req as AuthedRequest).userId);
    res.status(204).end();
  }),
);

jobsRouter.delete(
  "/:id/save",
  handler(async (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    await db.delete(interactions).where(and(eq(interactions.userId, (req as AuthedRequest).userId), eq(interactions.jobId, id), eq(interactions.type, "save")));
    invalidateUserFeed((req as AuthedRequest).userId);
    res.status(204).end();
  }),
);

jobsRouter.put(
  "/:id/dismiss",
  handler(async (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { reason } = parse(z.object({ reason: DismissReason }), req.body);
    await db
      .insert(interactions)
      .values({ userId: (req as AuthedRequest).userId, jobId: id, type: "dismiss", reason })
      .onConflictDoUpdate({ target: [interactions.userId, interactions.jobId, interactions.type], set: { reason } });
    invalidateUserFeed((req as AuthedRequest).userId);
    res.status(204).end();
  }),
);

jobsRouter.delete(
  "/:id/dismiss",
  handler(async (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    await db.delete(interactions).where(and(eq(interactions.userId, (req as AuthedRequest).userId), eq(interactions.jobId, id), eq(interactions.type, "dismiss")));
    invalidateUserFeed((req as AuthedRequest).userId);
    res.status(204).end();
  }),
);
