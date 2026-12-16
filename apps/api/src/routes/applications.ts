import { Router } from "express";
import { and, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { draftOutreach } from "@jobradar/style";
import { z } from "zod";
import { applicationFlags, ApplicationStatus } from "@jobradar/shared";
import { db } from "../db/client.js";
import { applicationEvents, applications, inboundEmails, jobs, reminders, resumeViews } from "../db/schema.js";
import { requireProfile, scheduleReminders } from "../services/apply.js";
import { handler, HttpError, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";

const Create = z.union([
  z.object({ jobId: z.string().uuid(), status: ApplicationStatus.default("applied") }),
  z.object({
    title: z.string().trim().min(1).max(200),
    companyName: z.string().trim().min(1).max(120),
    url: z.string().url().max(2000).nullable().default(null),
    status: ApplicationStatus.default("applied"),
  }),
]);

const Update = z.object({
  status: ApplicationStatus.optional(),
  notes: z.string().max(5000).optional(),
});

export const applicationsRouter = Router();

applicationsRouter.get(
  "/",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const rows = await db
      .select({ app: applications, jobClosedAt: jobs.closedAt, applyUrl: jobs.applyUrl })
      .from(applications)
      .leftJoin(jobs, eq(jobs.id, applications.jobId))
      .where(eq(applications.userId, userId))
      .orderBy(desc(applications.updatedAt));
    const now = new Date();
    const ids = rows.map((r) => r.app.id);
    const views = ids.length
      ? await db.select({ id: resumeViews.applicationId, count: sql<number>`count(*)::int`, lastAt: sql<Date>`max(${resumeViews.viewedAt})` }).from(resumeViews).where(inArray(resumeViews.applicationId, ids)).groupBy(resumeViews.applicationId)
      : [];
    const mails = ids.length
      ? await db
          .select({ applicationId: inboundEmails.applicationId, kind: inboundEmails.kind, subject: inboundEmails.subject, receivedAt: inboundEmails.receivedAt, evidence: inboundEmails.evidence, movedTo: inboundEmails.movedTo })
          .from(inboundEmails)
          .where(and(eq(inboundEmails.userId, userId), inArray(inboundEmails.applicationId, ids)))
          .orderBy(desc(inboundEmails.receivedAt))
      : [];
    const due = ids.length
      ? await db
          .select({ id: reminders.id, applicationId: reminders.applicationId, kind: reminders.kind, dueAt: reminders.dueAt })
          .from(reminders)
          .where(and(eq(reminders.userId, userId), isNull(reminders.sentAt), isNull(reminders.dismissedAt), lte(reminders.dueAt, now)))
          .orderBy(desc(reminders.dueAt))
      : [];
    res.json({
      items: rows.map(({ app, jobClosedAt, applyUrl }) => ({
        ...app,
        url: app.url ?? applyUrl ?? null,
        jobClosedAt,
        views: (({ count, lastAt }) => ({ count, lastAt }))(views.find((v) => v.id === app.id) ?? { count: 0, lastAt: null }),
        emails: mails.filter((m) => m.applicationId === app.id).slice(0, 5).map(({ applicationId: _a, ...m }) => m),
        reminder: app.status === "applied" ? (due.find((d) => d.applicationId === app.id) ?? null) : null,
        ...applicationFlags({ status: app.status, appliedAt: app.appliedAt, lastSignalAt: app.lastSignalAt, jobClosedAt }, now),
      })),
    });
  }),
);

/** Idempotent: tracking the same job twice returns the existing application. */
applicationsRouter.post(
  "/",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const body = parse(Create, req.body);
    const now = new Date();
    const appliedAt = body.status === "saved" ? null : now;
    let values: typeof applications.$inferInsert;
    if ("jobId" in body) {
      const [job] = await db.select({ title: jobs.title, companyName: jobs.companyName, applyUrl: jobs.applyUrl }).from(jobs).where(eq(jobs.id, body.jobId)).limit(1);
      if (!job) throw new HttpError(404, "Job not found.", "not_found");
      values = { userId, jobId: body.jobId, title: job.title, companyName: job.companyName, url: job.applyUrl, status: body.status, appliedAt, lastSignalAt: now };
    } else {
      values = { userId, jobId: null, title: body.title, companyName: body.companyName, url: body.url, status: body.status, appliedAt, lastSignalAt: now };
    }
    const app = await db.transaction(async (tx) => {
      const [created] = await tx.insert(applications).values(values).onConflictDoNothing().returning();
      if (created) {
        await tx.insert(applicationEvents).values({ applicationId: created.id, userId, type: "created", data: { status: created.status } });
        if (created.status === "applied") await scheduleReminders(tx, userId, created.id, now);
        return { row: created, created: true };
      }
      const [existing] = await tx.select().from(applications).where(and(eq(applications.userId, userId), eq(applications.jobId, values.jobId!))).limit(1);
      return { row: existing!, created: false };
    });
    res.status(app.created ? 201 : 200).json(app.row);
  }),
);

applicationsRouter.patch(
  "/:id",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const id = parse(z.string().uuid(), req.params.id);
    const body = parse(Update, req.body);
    const now = new Date();
    const result = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(applications).where(and(eq(applications.id, id), eq(applications.userId, userId))).limit(1);
      if (!current) throw new HttpError(404, "Application not found.", "not_found");
      const statusChanged = body.status && body.status !== current.status;
      const [updated] = await tx
        .update(applications)
        .set({
          ...(body.status ? { status: body.status } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          ...(statusChanged ? { lastSignalAt: now, appliedAt: current.appliedAt ?? (body.status !== "saved" ? now : null) } : {}),
          updatedAt: now,
        })
        .where(and(eq(applications.id, id), eq(applications.userId, userId)))
        .returning();
      if (statusChanged) await tx.insert(applicationEvents).values({ applicationId: id, userId, type: "status_changed", data: { from: current.status, to: body.status } });
      if (statusChanged && body.status === "applied") await scheduleReminders(tx, userId, id, current.appliedAt ?? now);
      return updated!;
    });
    res.json(result);
  }),
);

applicationsRouter.get(
  "/:id/events",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const id = parse(z.string().uuid(), req.params.id);
    const rows = await db.select().from(applicationEvents).where(and(eq(applicationEvents.applicationId, id), eq(applicationEvents.userId, userId))).orderBy(applicationEvents.createdAt);
    res.json({ items: rows });
  }),
);

applicationsRouter.delete(
  "/:id",
  handler(async (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    await db.delete(applications).where(and(eq(applications.id, id), eq(applications.userId, (req as AuthedRequest).userId)));
    res.status(204).end();
  }),
);

/** Follow-up drafts: built from the profile and the job only, lint-clean, never sent by us. */
applicationsRouter.post(
  "/:id/outreach",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const id = parse(z.string().uuid(), req.params.id);
    const { kind } = parse(z.object({ kind: z.enum(["email", "linkedin", "referral"]) }), req.body);
    const [app] = await db.select({ app: applications, structured: jobs.structured }).from(applications).leftJoin(jobs, eq(jobs.id, applications.jobId)).where(and(eq(applications.id, id), eq(applications.userId, userId))).limit(1);
    if (!app) throw new HttpError(404, "Application not found.", "not_found");
    const profile = await requireProfile(userId);
    const appliedOn = app.app.appliedAt ? app.app.appliedAt.toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" }) : null;
    const d = draftOutreach(kind, profile, { title: app.app.title, companyName: app.app.companyName, structured: app.structured ?? { mustHaveSkills: [], niceToHaveSkills: [] } }, { appliedOn });
    const gmailUrl = kind === "linkedin" ? null : `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(d.subject ?? "")}&body=${encodeURIComponent(d.text)}`;
    res.json({ ...d, gmailUrl });
  }),
);
