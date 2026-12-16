import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { buildResume, draftAnswers, lintText, resumeLines, type ResumeDoc } from "@jobradar/style";
import type { Profile } from "@jobradar/shared";
import { db } from "../db/client.js";
import { answerBank, applicationEvents, applications, applyQueue, connections, jobs, reminders, resumeVersions, type QueueAnswer } from "../db/schema.js";
import { HttpError } from "../lib/http.js";
import { getProfile } from "../routes/profile.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Db = typeof db | Tx;

export const lintSummary = (doc: ResumeDoc) => {
  const issues = resumeLines(doc).flatMap((l) => lintText(l).issues);
  return { ok: issues.length === 0, issues: issues.length };
};

export async function requireProfile(userId: string): Promise<Profile> {
  const p = await getProfile(userId);
  if (!p) throw new HttpError(409, "Set up your profile first.", "no_profile");
  return p.data;
}

export async function baseResume(userId: string, profile?: Profile) {
  const p = profile ?? (await requireProfile(userId));
  return buildResume(p);
}

/**
 * "I want to apply": tailored resume version + drafted answers + checklist, in one queue item.
 * Idempotent per job: asking twice returns the same item.
 */
export async function enqueueJob(userId: string, jobId: string) {
  const [existing] = await db.select().from(applyQueue).where(and(eq(applyQueue.userId, userId), eq(applyQueue.jobId, jobId))).limit(1);
  if (existing) return { item: existing, created: false };
  const [job] = await db.select({ id: jobs.id, title: jobs.title, companyName: jobs.companyName, structured: jobs.structured }).from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new HttpError(404, "Job not found.", "not_found");
  const profile = await requireProfile(userId);
  const target = { title: job.title, companyName: job.companyName, structured: job.structured };
  const doc = buildResume(profile, target);
  const bank = await db.select({ key: answerBank.key, question: answerBank.question, answer: answerBank.answer }).from(answerBank).where(eq(answerBank.userId, userId));
  const answers: QueueAnswer[] = draftAnswers(profile, bank, target);

  return db.transaction(async (tx) => {
    const [rv] = await tx.insert(resumeVersions).values({ userId, jobId, doc, source: "tailored", lint: lintSummary(doc) }).returning({ id: resumeVersions.id });
    const [item] = await tx.insert(applyQueue).values({ userId, jobId, resumeVersionId: rv!.id, answers }).onConflictDoNothing().returning();
    if (item) return { item, created: true };
    // Lost a race with a parallel request: use theirs.
    await tx.delete(resumeVersions).where(eq(resumeVersions.id, rv!.id));
    const [again] = await tx.select().from(applyQueue).where(and(eq(applyQueue.userId, userId), eq(applyQueue.jobId, jobId))).limit(1);
    return { item: again!, created: false };
  });
}

const DAY = 864e5;

/** Follow-up reminders on day 5 and day 10 after applying. */
export async function scheduleReminders(tx: Db, userId: string, applicationId: string, appliedAt: Date) {
  await tx
    .insert(reminders)
    .values([
      { userId, applicationId, kind: "follow_up_5", dueAt: new Date(appliedAt.getTime() + 5 * DAY) },
      { userId, applicationId, kind: "follow_up_10", dueAt: new Date(appliedAt.getTime() + 10 * DAY) },
    ])
    .onConflictDoNothing();
}

/**
 * Record that the user applied to a tracked job (from the queue, the extension or the board).
 * Creates the application or moves an existing one to "applied". Idempotent.
 */
export async function markApplied(userId: string, jobId: string, opts: { source: "queue" | "extension" | "board"; resumeVersionId?: string | null }) {
  const [job] = await db.select({ title: jobs.title, companyName: jobs.companyName, applyUrl: jobs.applyUrl }).from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new HttpError(404, "Job not found.", "not_found");
  const now = new Date();
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(applications).where(and(eq(applications.userId, userId), eq(applications.jobId, jobId))).limit(1);
    let app;
    if (!current) {
      [app] = await tx
        .insert(applications)
        .values({ userId, jobId, title: job.title, companyName: job.companyName, url: job.applyUrl, status: "applied", appliedAt: now, lastSignalAt: now, resumeVersionId: opts.resumeVersionId ?? null })
        .returning();
      await tx.insert(applicationEvents).values({ applicationId: app!.id, userId, type: "created", data: { status: "applied", source: opts.source } });
    } else if (current.status === "saved") {
      [app] = await tx
        .update(applications)
        .set({ status: "applied", appliedAt: now, lastSignalAt: now, updatedAt: now, resumeVersionId: opts.resumeVersionId ?? current.resumeVersionId })
        .where(eq(applications.id, current.id))
        .returning();
      await tx.insert(applicationEvents).values({ applicationId: current.id, userId, type: "status_changed", data: { from: "saved", to: "applied", source: opts.source } });
    } else {
      // Already applied or further along: only attach the resume version if we didn't have one.
      if (opts.resumeVersionId && !current.resumeVersionId) await tx.update(applications).set({ resumeVersionId: opts.resumeVersionId }).where(eq(applications.id, current.id));
      return { application: current, created: false };
    }
    await scheduleReminders(tx, userId, app!.id, now);
    await tx.update(applyQueue).set({ status: "applied", updatedAt: now }).where(and(eq(applyQueue.userId, userId), eq(applyQueue.jobId, jobId)));
    return { application: app!, created: !current };
  });
}

// ---------------------------------------------------------------- per-user connection tokens

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 24) => randomBytes(bytes).toString("base64url");

export async function getConnection(userId: string) {
  const [row] = await db.select().from(connections).where(eq(connections.userId, userId)).limit(1);
  if (row) return row;
  // The inbox token is lowercase so it survives email address case-folding.
  const [created] = await db.insert(connections).values({ userId, inboxToken: randomBytes(10).toString("hex") }).onConflictDoNothing().returning();
  if (created) return created;
  const [again] = await db.select().from(connections).where(eq(connections.userId, userId)).limit(1);
  return again!;
}
