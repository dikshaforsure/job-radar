import { Router } from "express";
import { and, asc, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { diffResume, factLock, factsFromProfile, DEFAULT_QUESTIONS, type ResumeDoc } from "@jobradar/style";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { answerBank, applyQueue, connections, drives, jobs, reminders, resumeVersions } from "../db/schema.js";
import { handler, HttpError, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";
import { baseResume, enqueueJob, getConnection, lintSummary, markApplied, randomToken, requireProfile, sha256 } from "../services/apply.js";
import { renderResumePdf } from "../services/pdf.js";
import { getProfile } from "./profile.js";

const uid = (req: unknown) => (req as AuthedRequest).userId;
const Uuid = z.string().uuid();

// ---------------------------------------------------------------- answer bank
export const answersRouter = Router();
const Key = z.string().regex(/^[a-z0-9_]{2,40}$/, "Use 2–40 lowercase letters, digits or _");

answersRouter.get(
  "/",
  handler(async (req, res) => {
    const saved = await db.select().from(answerBank).where(eq(answerBank.userId, uid(req))).orderBy(asc(answerBank.key));
    const byKey = new Map(saved.map((s) => [s.key, s]));
    const defaults = DEFAULT_QUESTIONS.map((q) => ({ key: q.key, question: byKey.get(q.key)?.question ?? q.question, answer: byKey.get(q.key)?.answer ?? "", isDefault: true, updatedAt: byKey.get(q.key)?.updatedAt ?? null }));
    const custom = saved.filter((s) => !DEFAULT_QUESTIONS.some((q) => q.key === s.key)).map((s) => ({ key: s.key, question: s.question, answer: s.answer, isDefault: false, updatedAt: s.updatedAt }));
    res.json({ items: [...defaults, ...custom] });
  }),
);

answersRouter.put(
  "/:key",
  handler(async (req, res) => {
    const key = parse(Key, req.params.key);
    const body = parse(z.object({ question: z.string().trim().min(1).max(300).optional(), answer: z.string().max(4000) }), req.body);
    const question = body.question ?? DEFAULT_QUESTIONS.find((q) => q.key === key)?.question;
    if (!question) throw new HttpError(400, "question: required for a custom answer", "invalid_input");
    const [row] = await db
      .insert(answerBank)
      .values({ userId: uid(req), key, question, answer: body.answer })
      .onConflictDoUpdate({ target: [answerBank.userId, answerBank.key], set: { question, answer: body.answer, updatedAt: new Date() } })
      .returning();
    res.json(row);
  }),
);

answersRouter.delete(
  "/:key",
  handler(async (req, res) => {
    const key = parse(Key, req.params.key);
    await db.delete(answerBank).where(and(eq(answerBank.userId, uid(req)), eq(answerBank.key, key)));
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------- apply queue
export const queueRouter = Router();

queueRouter.post(
  "/",
  handler(async (req, res) => {
    const { jobId } = parse(z.object({ jobId: Uuid }), req.body);
    const r = await enqueueJob(uid(req), jobId);
    res.status(r.created ? 201 : 200).json(r.item);
  }),
);

queueRouter.get(
  "/",
  handler(async (req, res) => {
    const rows = await db
      .select({ item: applyQueue, title: jobs.title, companyName: jobs.companyName, applyUrl: jobs.applyUrl, closedAt: jobs.closedAt, deadline: jobs.deadline, approvedAt: resumeVersions.approvedAt })
      .from(applyQueue)
      .innerJoin(jobs, eq(jobs.id, applyQueue.jobId))
      .leftJoin(resumeVersions, eq(resumeVersions.id, applyQueue.resumeVersionId))
      .where(eq(applyQueue.userId, uid(req)))
      .orderBy(desc(applyQueue.updatedAt));
    res.json({ items: rows.map(({ item, ...j }) => ({ ...item, ...j, resumeApproved: !!j.approvedAt })) });
  }),
);

async function ownQueueItem(userId: string, id: string) {
  const [row] = await db.select().from(applyQueue).where(and(eq(applyQueue.id, id), eq(applyQueue.userId, userId))).limit(1);
  if (!row) throw new HttpError(404, "Queue item not found.", "not_found");
  return row;
}

queueRouter.get(
  "/:id",
  handler(async (req, res) => {
    const item = await ownQueueItem(uid(req), parse(Uuid, req.params.id));
    const [job] = await db.select({ id: jobs.id, title: jobs.title, companyName: jobs.companyName, applyUrl: jobs.applyUrl, url: jobs.url, closedAt: jobs.closedAt, deadline: jobs.deadline }).from(jobs).where(eq(jobs.id, item.jobId)).limit(1);
    const [resume] = item.resumeVersionId ? await db.select().from(resumeVersions).where(eq(resumeVersions.id, item.resumeVersionId)).limit(1) : [];
    const base = await baseResume(uid(req));
    res.json({ item, job, resume: resume ?? null, base, diff: resume ? diffResume(base, resume.doc) : [] });
  }),
);

const Answer = z.object({ key: z.string().max(40), question: z.string().max(300), answer: z.string().max(4000), source: z.enum(["bank", "profile", "draft", "empty", "edited"]) });
queueRouter.patch(
  "/:id",
  handler(async (req, res) => {
    const userId = uid(req);
    const item = await ownQueueItem(userId, parse(Uuid, req.params.id));
    const body = parse(
      z.object({
        answers: z.array(Answer).max(40).optional(),
        checklist: z.object({ resume: z.boolean(), answers: z.boolean(), opened: z.boolean(), submitted: z.boolean() }).partial().optional(),
        status: z.enum(["preparing", "ready", "applied", "dropped"]).optional(),
      }),
      req.body,
    );
    if (body.status === "applied") {
      await markApplied(userId, item.jobId, { source: "queue", resumeVersionId: item.resumeVersionId });
    }
    const checklist = { ...item.checklist, ...(body.checklist ?? {}), ...(body.status === "applied" ? { submitted: true } : {}) };
    const [row] = await db
      .update(applyQueue)
      .set({ ...(body.answers ? { answers: body.answers } : {}), checklist, ...(body.status ? { status: body.status } : {}), updatedAt: new Date() })
      .where(and(eq(applyQueue.id, item.id), eq(applyQueue.userId, userId)))
      .returning();
    res.json(row);
  }),
);

queueRouter.delete(
  "/:id",
  handler(async (req, res) => {
    await db.delete(applyQueue).where(and(eq(applyQueue.id, parse(Uuid, req.params.id)), eq(applyQueue.userId, uid(req))));
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------- resume versions
export const resumesRouter = Router();

const ResumeDocSchema: z.ZodType<ResumeDoc> = z.object({
  name: z.string().max(120),
  contact: z.array(z.string().max(300)).max(8),
  summary: z.string().max(1200),
  education: z.array(z.object({ degree: z.string().max(200), institution: z.string().max(200), detail: z.string().max(200) })).max(4),
  skills: z.array(z.string().max(60)).max(60),
  highlighted: z.array(z.string().max(60)).max(60),
  projects: z.array(z.object({ name: z.string().max(120), url: z.string().max(300).nullable(), skills: z.array(z.string().max(60)).max(20), bullets: z.array(z.string().max(400)).max(8) })).max(8),
  target: z.object({ title: z.string().max(300), companyName: z.string().max(200) }).nullable(),
});

async function pdfResponse(res: import("express").Response, doc: ResumeDoc, name: string) {
  const bytes = await renderResumePdf(doc);
  res.setHeader("content-type", "application/pdf");
  res.setHeader("content-disposition", `inline; filename="${name.replace(/[^a-z0-9._-]+/gi, "_")}.pdf"`);
  res.setHeader("cache-control", "private, no-store");
  res.end(Buffer.from(bytes));
}

resumesRouter.get(
  "/base/pdf",
  handler(async (req, res) => {
    const doc = await baseResume(uid(req));
    await pdfResponse(res, doc, `${doc.name || "resume"}`);
  }),
);

async function ownResume(userId: string, id: string) {
  const [row] = await db.select().from(resumeVersions).where(and(eq(resumeVersions.id, id), eq(resumeVersions.userId, userId))).limit(1);
  if (!row) throw new HttpError(404, "Resume not found.", "not_found");
  return row;
}

resumesRouter.get(
  "/:id",
  handler(async (req, res) => {
    res.json(await ownResume(uid(req), parse(Uuid, req.params.id)));
  }),
);

resumesRouter.get(
  "/:id/pdf",
  handler(async (req, res) => {
    const r = await ownResume(uid(req), parse(Uuid, req.params.id));
    await pdfResponse(res, r.doc, `${r.doc.name || "resume"}${r.doc.target ? `_${r.doc.target.companyName}` : ""}`);
  }),
);

/** Manual edits are allowed, but they must still pass fact-lock against the profile. */
resumesRouter.put(
  "/:id",
  handler(async (req, res) => {
    const userId = uid(req);
    const current = await ownResume(userId, parse(Uuid, req.params.id));
    const doc = parse(ResumeDocSchema, req.body?.doc);
    const profile = await requireProfile(userId);
    const facts = factsFromProfile(profile, [doc.target?.title, doc.target?.companyName, current.doc.target?.title, current.doc.target?.companyName]);
    const text = [doc.name, ...doc.contact, doc.summary, ...doc.education.flatMap((e) => [e.degree, e.institution, e.detail]), ...doc.skills, ...doc.projects.flatMap((p) => [p.name, p.url ?? "", ...p.skills, ...p.bullets])].join("\n");
    const lock = factLock(facts, text);
    if (!lock.ok) {
      res.status(422).json({ error: "fact_lock", message: "Some details aren't in your profile. Add them to your profile first, or remove them.", violations: lock.violations });
      return;
    }
    const [row] = await db.update(resumeVersions).set({ doc, source: "edited", lint: lintSummary(doc), approvedAt: null }).where(eq(resumeVersions.id, current.id)).returning();
    res.json(row);
  }),
);

resumesRouter.post(
  "/:id/approve",
  handler(async (req, res) => {
    const userId = uid(req);
    const r = await ownResume(userId, parse(Uuid, req.params.id));
    const [row] = await db.update(resumeVersions).set({ approvedAt: new Date() }).where(eq(resumeVersions.id, r.id)).returning();
    await db
      .update(applyQueue)
      .set({ checklist: sql`${applyQueue.checklist} || '{"resume": true}'::jsonb`, updatedAt: new Date() })
      .where(and(eq(applyQueue.userId, userId), eq(applyQueue.resumeVersionId, r.id)));
    res.json(row);
  }),
);

// ---------------------------------------------------------------- connections
export const connectionsRouter = Router();

connectionsRouter.get(
  "/",
  handler(async (req, res) => {
    const c = await getConnection(uid(req));
    res.json({
      inboxAddress: env.INBOUND_EMAIL_DOMAIN ? `u-${c.inboxToken}@${env.INBOUND_EMAIL_DOMAIN}` : null,
      telegram: { linked: !!c.telegramChatId, botUsername: env.TELEGRAM_BOT_USERNAME ?? null, configured: !!env.TELEGRAM_BOT_TOKEN },
      extension: { hasToken: !!c.extensionTokenHash, createdAt: c.extensionTokenCreatedAt },
    });
  }),
);

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
connectionsRouter.post(
  "/telegram-code",
  handler(async (req, res) => {
    await getConnection(uid(req));
    const bytes = (await import("node:crypto")).randomBytes(8);
    const code = [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    await db.update(connections).set({ telegramLinkCode: code, telegramLinkExpiresAt: expiresAt }).where(eq(connections.userId, uid(req)));
    res.json({ code, expiresAt, deepLink: env.TELEGRAM_BOT_USERNAME ? `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=${code}` : null });
  }),
);

connectionsRouter.delete(
  "/telegram",
  handler(async (req, res) => {
    await db.update(connections).set({ telegramChatId: null, telegramLinkCode: null, telegramLinkExpiresAt: null }).where(eq(connections.userId, uid(req)));
    res.status(204).end();
  }),
);

connectionsRouter.post(
  "/extension-token",
  handler(async (req, res) => {
    await getConnection(uid(req));
    const token = `jrx_${randomToken(24)}`;
    await db.update(connections).set({ extensionTokenHash: sha256(token), extensionTokenCreatedAt: new Date() }).where(eq(connections.userId, uid(req)));
    res.status(201).json({ token });
  }),
);

connectionsRouter.delete(
  "/extension-token",
  handler(async (req, res) => {
    await db.update(connections).set({ extensionTokenHash: null, extensionTokenCreatedAt: null }).where(eq(connections.userId, uid(req)));
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------- reminders and drives
export const remindersRouter = Router();
remindersRouter.post(
  "/:id/dismiss",
  handler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const [row] = await db.update(reminders).set({ dismissedAt: new Date() }).where(and(eq(reminders.id, id), eq(reminders.userId, uid(req)))).returning({ id: reminders.id });
    if (!row) throw new HttpError(404, "Reminder not found.", "not_found");
    res.status(204).end();
  }),
);

export const drivesRouter = Router();
drivesRouter.get(
  "/",
  handler(async (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const rows = await db
      .select()
      .from(drives)
      .where(or(isNull(drives.registrationCloses), gte(drives.registrationCloses, today)))
      .orderBy(sql`${drives.registrationCloses} asc nulls last`, desc(drives.createdAt))
      .limit(50);
    const batch = (await getProfile(uid(req)))?.data.education.batch ?? null;
    res.json({ items: rows.map((d) => ({ ...d, eligible: !d.batches.length || batch == null ? null : d.batches.includes(batch) })) });
  }),
);

