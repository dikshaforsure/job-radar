import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyJobStructured, extractJobRules, type Profile } from "@jobradar/shared";
import { createApp } from "../src/app.js";
import { db, pool } from "../src/db/client.js";
import { applications, jobs } from "../src/db/schema.js";
import { eq } from "drizzle-orm";

const app = createApp();

async function signUp(email: string) {
  const agent = request.agent(app);
  const res = await agent
    .post("/api/auth/sign-up/email")
    .set("origin", "http://localhost:5173")
    .send({ email, password: "test-password-123", name: "Test User" });
  expect(res.status, res.text).toBe(200);
  return agent;
}

const profile: Profile = {
  fullName: "Test User",
  education: { degree: "B.Tech", branch: "CSE", institution: "Test Institute", batch: 2026, cgpa: { value: 8.1, scale: 10 }, activeBacklogs: 0 },
  skills: [
    { name: "React", evidence: "project" },
    { name: "Node.js", evidence: "project" },
    { name: "SQL", evidence: "claimed" },
  ],
  projects: [{ name: "Campus Hub", description: "A React and Node.js app for club events.", skills: ["React", "Node.js"], url: null }],
  experienceMonths: 0,
  githubUsername: null,
  preferences: { roles: ["Software Engineer"], locations: ["Bengaluru"], modes: [], jobTypes: ["full_time"], minStipendMonthly: null, minCtcLpa: null },
};

const DESC = `We are hiring Software Engineers from the 2025 and 2026 batch.
Requirements: React, Node.js and SQL. B.Tech/B.E. in CSE or IT with minimum 7 CGPA.
Nice to have: Docker.`;

let jobId = "";
let otherBatchJobId = "";

beforeAll(async () => {
  const base = {
    source: "greenhouse",
    companyName: "Testco",
    url: "https://boards.greenhouse.io/testco/jobs/1",
    applyUrl: "https://boards.greenhouse.io/testco/jobs/1",
    locationText: "Bengaluru, India",
    rawHash: "h",
    isIndia: true,
    isTech: true,
    isEntry: true,
  };
  const s1 = extractJobRules({ title: "Software Engineer, New Grad", locationText: "Bengaluru, India", descriptionText: DESC });
  const s2 = { ...emptyJobStructured(), level: "new_grad" as const, batches: [2023], locations: s1.locations, mustHaveSkills: ["Java"] };
  const [a, b] = await db
    .insert(jobs)
    .values([
      { ...base, dedupeKey: "greenhouse:testco:1", externalId: "1", title: "Software Engineer, New Grad", descriptionText: DESC, structured: s1 },
      { ...base, dedupeKey: "greenhouse:testco:2", externalId: "2", title: "Java Developer", descriptionText: "Java. 2023 batch only.", structured: s2 },
    ])
    .returning({ id: jobs.id });
  jobId = a!.id;
  otherBatchJobId = b!.id;
});

afterAll(async () => {
  await pool.end();
});

describe("API", () => {
  it("health check works without auth", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it("protects routes", async () => {
    expect((await request(app).get("/api/profile")).status).toBe(401);
    expect((await request(app).get("/api/jobs/feed")).status).toBe(401);
  });

  it("runs the core loop: profile → feed → fit check → track → flags", async () => {
    const asha = await signUp("asha@example.test");

    expect((await asha.get("/api/jobs/feed")).status).toBe(409); // no profile yet

    const bad = await asha.put("/api/profile").send({ profile: { ...profile, education: { ...profile.education, batch: 1890 } }, version: 0 });
    expect(bad.status).toBe(400);

    const saved = await asha.put("/api/profile").send({ profile, version: 0 });
    expect(saved.status).toBe(200);
    expect(saved.body.version).toBe(1);
    expect((await asha.put("/api/profile").send({ profile, version: 0 })).status).toBe(409); // stale version

    const feed = await asha.get("/api/jobs/feed");
    expect(feed.status).toBe(200);
    // Other test files share this database, so look only at this file's two jobs.
    const [first, second] = feed.body.items.filter((i: { id: string }) => i.id === jobId || i.id === otherBatchJobId);
    expect(first.id).toBe(jobId);
    expect(first.eligibility).toBe("eligible");
    expect(first.bucket).toBe("strong");
    expect(second.id).toBe(otherBatchJobId);
    expect(second.eligibility).toBe("mismatch");
    expect(second.blockers.join(" ")).toMatch(/2023/);

    const fit = await asha.post(`/api/jobs/${jobId}/fit-check`);
    expect(fit.status).toBe(200);
    expect(fit.body.strengths.map((s: { skill: string }) => s.skill)).toEqual(expect.arrayContaining(["React", "Node.js"]));
    expect(fit.body.narrative).toBeNull(); // AI is off in tests; deterministic part still works

    const t1 = await asha.post("/api/applications").send({ jobId });
    const t2 = await asha.post("/api/applications").send({ jobId });
    expect(t1.status).toBe(201);
    expect(t2.status).toBe(200);
    expect(t2.body.id).toBe(t1.body.id); // idempotent

    const moved = await asha.patch(`/api/applications/${t1.body.id}`).send({ status: "interview" });
    expect(moved.body.status).toBe("interview");
    const events = await asha.get(`/api/applications/${t1.body.id}/events`);
    expect(events.body.items.map((e: { type: string }) => e.type)).toEqual(["created", "status_changed"]);

    // Posting taken down → "likely filled" flag appears on the board.
    await db.update(jobs).set({ closedAt: new Date() }).where(eq(jobs.id, jobId));
    const board = await asha.get("/api/applications");
    expect(board.body.items[0].flags).toContain("posting_closed");
    await db.update(jobs).set({ closedAt: null }).where(eq(jobs.id, jobId));

    // Old application with no news → "likely ghosted".
    await db.update(applications).set({ status: "applied", appliedAt: new Date(Date.now() - 30 * 864e5), lastSignalAt: new Date(Date.now() - 30 * 864e5) }).where(eq(applications.id, t1.body.id));
    const board2 = await asha.get("/api/applications");
    expect(board2.body.items[0].flags).toContain("likely_ghosted");

    const dismissed = await asha.put(`/api/jobs/${otherBatchJobId}/dismiss`).send({ reason: "not_eligible" });
    expect(dismissed.status).toBe(204);
    const feed2 = await asha.get("/api/jobs/feed");
    expect(feed2.body.items.map((i: { id: string }) => i.id)).not.toContain(otherBatchJobId);
  });

  it("keeps each user's data private", async () => {
    const ravi = await signUp("ravi@example.test");
    const mine = await ravi.get("/api/applications");
    expect(mine.body.items).toEqual([]);
    const [asha] = await db.select().from(applications).limit(1);
    const patch = await ravi.patch(`/api/applications/${asha!.id}`).send({ status: "offer" });
    expect(patch.status).toBe(404);
    await ravi.delete(`/api/applications/${asha!.id}`);
    expect((await db.select().from(applications).where(eq(applications.id, asha!.id))).length).toBe(1);
    expect((await ravi.get("/api/admin/stats")).status).toBe(403);
  });

  it("refuses unsafe links in the resolver", async () => {
    const u = await signUp("link@example.test");
    const res = await u.post("/api/jobs/resolve").send({ url: "http://169.254.169.254/latest/meta-data" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("unsafe_url");
    const form = await u.post("/api/jobs/resolve").send({ url: "https://docs.google.com/forms/d/e/abc/viewform" });
    expect(form.status).toBe(422);
  });

  it("rejects non-PDF uploads", async () => {
    const u = await signUp("pdf@example.test");
    const res = await u.post("/api/profile/resume").attach("resume", Buffer.from("hello world"), "resume.pdf");
    expect(res.status).toBe(415);
  });
});
