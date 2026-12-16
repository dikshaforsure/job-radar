import "./env.js";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { NormalizedPosting } from "@jobradar/ats";
import { makeJob, uid, userWithProfile } from "../phase1/helpers.js";
import { db } from "../../src/db/client.js";
import { applications, applyQueue, jobs } from "../../src/db/schema.js";
import { upsertPostings } from "../../src/services/jobs.js";

/**
 * At-least-once delivery means the same work can run twice at the same moment: two worker copies
 * picking up a retried job, a double-tapped button, a replayed offline write. None may duplicate.
 */
describe("duplicate work has one effect", () => {
  it("parallel ingests of the same posting store one job", async () => {
    const token = `dup${uid()}`;
    const posting: NormalizedPosting = {
      source: "greenhouse",
      externalId: "42",
      title: "Graduate Software Engineer",
      url: `https://boards.greenhouse.io/${token}/jobs/42`,
      applyUrl: `https://boards.greenhouse.io/${token}/jobs/42`,
      locationText: "Pune, India",
      department: null,
      deadline: null,
      employmentType: null,
      postedAt: null,
      companyName: "Dupco",
      descriptionText: "2026 batch. B.Tech CSE. Java and SQL.",
    } as NormalizedPosting;
    await Promise.all(Array.from({ length: 6 }, () => upsertPostings([posting], { companyId: null, companyName: "Dupco", boardToken: token })));
    const rows = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.url, posting.url));
    expect(rows).toHaveLength(1);
  });

  it("a double-tapped 'Mark applied' creates one application", async () => {
    const agent = await userWithProfile();
    const job = await makeJob();
    const results = await Promise.all(Array.from({ length: 5 }, () => agent.post("/api/applications").send({ jobId: job.id, status: "applied" })));
    expect(results.every((r) => r.status < 300 || r.status === 409)).toBe(true);
    const me = (await agent.get("/api/auth/get-session")).body.user.id as string;
    expect(await db.select().from(applications).where(and(eq(applications.userId, me), eq(applications.jobId, job.id)))).toHaveLength(1);
  });

  it("a double-tapped 'Prepare application' queues one item", async () => {
    const agent = await userWithProfile();
    const job = await makeJob();
    const results = await Promise.all(Array.from({ length: 4 }, () => agent.post("/api/queue").send({ jobId: job.id })));
    expect(results.every((r) => r.status < 300 || r.status === 409), results.map((r) => r.status).join()).toBe(true);
    const me = (await agent.get("/api/auth/get-session")).body.user.id as string;
    expect(await db.select().from(applyQueue).where(and(eq(applyQueue.userId, me), eq(applyQueue.jobId, job.id)))).toHaveLength(1);
  });
});
