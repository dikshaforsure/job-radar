import "./env.js";
import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, makeJob, removeJobs, signUp, userWithProfile, type Agent } from "./helpers.js";
import { db, pool } from "../../src/db/client.js";
import { applications } from "../../src/db/schema.js";

let asha: Agent;
let ravi: Agent;
let jobId: string;
beforeAll(async () => {
  asha = await userWithProfile();
  ravi = await userWithProfile("Ravi");
  jobId = (await makeJob()).id;
});
afterAll(async () => {
  await removeJobs();
  await pool.end();
});

const UUID = "00000000-0000-4000-8000-000000000000";
const pdf = (r: any) => {
  expect(r.status, r.text).toBe(200);
  expect(r.headers["content-type"]).toMatch(/application\/pdf/);
  expect(Buffer.from(r.body).subarray(0, 5).toString()).toBe("%PDF-");
};

describe("auth on new user endpoints", () => {
  it.each([
    ["get", "/api/answers"], ["put", "/api/answers/phone"], ["delete", "/api/answers/phone"],
    ["get", "/api/queue"], ["post", "/api/queue"], ["get", `/api/queue/${UUID}`], ["patch", `/api/queue/${UUID}`],
    ["post", `/api/resumes/${UUID}/approve`], ["put", `/api/resumes/${UUID}`], ["get", `/api/resumes/${UUID}/pdf`], ["get", "/api/resumes/base/pdf"],
    ["post", `/api/applications/${UUID}/outreach`], ["post", `/api/reminders/${UUID}/dismiss`],
    ["get", "/api/connections"], ["post", "/api/connections/telegram-code"], ["delete", "/api/connections/telegram"],
    ["post", "/api/connections/extension-token"], ["delete", "/api/connections/extension-token"],
  ] as const)("%s %s → 401", async (m, path) => {
    expect((await request(app)[m](path)).status).toBe(401);
  });
});

describe("answer bank", () => {
  it("returns empty defaults", async () => {
    const res = await asha.get("/api/answers");
    expect(res.status, res.text).toBe(200);
    const keys = res.body.items.map((a: any) => a.key);
    expect(keys).toEqual(expect.arrayContaining(["notice_period", "relocate", "phone", "linkedin", "github", "portfolio", "expected_ctc", "why_company", "work_auth_india"]));
    expect(res.body.items.every((a: any) => a.answer === "")).toBe(true);
  });

  it("upserts, stays private and deletes", async () => {
    expect((await asha.put("/api/answers/phone").send({ answer: "9876500001" })).status).toBeLessThan(300);
    expect((await asha.put("/api/answers/phone").send({ answer: "9876500002" })).status).toBeLessThan(300);
    const mine = (await asha.get("/api/answers")).body.items.filter((a: any) => a.key === "phone");
    expect(mine).toHaveLength(1);
    expect(mine[0].answer).toBe("9876500002");
    expect((await ravi.get("/api/answers")).body.items.find((a: any) => a.key === "phone").answer).toBe("");
    await ravi.delete("/api/answers/phone");
    expect((await asha.get("/api/answers")).body.items.find((a: any) => a.key === "phone").answer).toBe("9876500002");
    expect((await asha.delete("/api/answers/phone")).status).toBeLessThan(300);
    expect((await asha.get("/api/answers")).body.items.find((a: any) => a.key === "phone").answer).toBe("");
  });

  it.each(["A", "Has-Dash", "x", "a".repeat(41), "sp%20ace"])("rejects key %s", async (key) => {
    expect((await asha.put(`/api/answers/${key}`).send({ answer: "y" })).status).toBe(400);
  });

  it("limits answer length", async () => {
    expect((await asha.put("/api/answers/custom_q").send({ question: "Q?", answer: "a".repeat(4000) })).status).toBeLessThan(300);
    expect((await asha.put("/api/answers/custom_q").send({ answer: "a".repeat(4001) })).status).toBe(400);
    expect((await asha.put("/api/answers/custom_q").send({})).status).toBe(400);
  });
});

describe("apply queue and resumes", () => {
  let item: any;
  let resumeId: string;

  it("is idempotent per job and builds a resume and answers", async () => {
    const a = await asha.post("/api/queue").send({ jobId });
    expect(a.status, a.text).toBe(201);
    const b = await asha.post("/api/queue").send({ jobId });
    expect(b.status, b.text).toBe(200);
    expect(b.body.id).toBe(a.body.id);
    expect((await asha.get("/api/queue")).body.items).toHaveLength(1);
    item = a.body;
    expect((await asha.post("/api/queue").send({ jobId: "nope" })).status).toBe(400);
    expect((await asha.post("/api/queue").send({ jobId: UUID })).status).toBe(404);
  });

  it("concurrent adds do not 500 or duplicate", async () => {
    const other = (await makeJob()).id;
    const rs = await Promise.all([1, 2, 3].map(() => ravi.post("/api/queue").send({ jobId: other })));
    expect(rs.map((r) => r.status).filter((s) => s >= 400)).toEqual([]);
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
  });

  it("lists and details for the owner only", async () => {
    const list = await asha.get("/api/queue");
    expect(list.body.items[0]).toMatchObject({ id: item.id, status: expect.any(String), checklist: expect.any(Object) });
    for (const k of ["title", "applyUrl", "closedAt"]) expect(JSON.stringify(list.body.items[0])).toContain(`"${k}`);
    const d = await asha.get(`/api/queue/${item.id}`);
    expect(d.status, d.text).toBe(200);
    resumeId = d.body.resumeVersionId ?? d.body.item?.resumeVersionId ?? d.body.resume?.id;
    expect(resumeId).toEqual(expect.any(String));
    expect((await ravi.get(`/api/queue/${item.id}`)).status).toBe(404);
    expect((await ravi.patch(`/api/queue/${item.id}`).send({ status: "dropped" })).status).toBe(404);
    expect((await asha.get("/api/queue/not-a-uuid")).status).toBe(400);
  });

  it("guards resumes: owner only, fact-locked edits", async () => {
    expect((await ravi.post(`/api/resumes/${resumeId}/approve`)).status).toBe(404);
    expect((await ravi.get(`/api/resumes/${resumeId}/pdf`)).status).toBe(404);
    const d = await asha.get(`/api/queue/${item.id}`);
    const doc = d.body.resume?.doc ?? d.body.resumeVersion?.doc ?? d.body.version?.doc;
    expect(doc).toBeTruthy();
    expect((await ravi.put(`/api/resumes/${resumeId}`).send({ doc })).status).toBe(404);
    const same = await asha.put(`/api/resumes/${resumeId}`).send({ doc });
    expect(same.status, same.text).toBeLessThan(300);

    for (const lie of ["Improved latency by 73% at Google.", "Led a team of 12 engineers.", "Skilled in Kubernetes."]) {
      const res = await asha.put(`/api/resumes/${resumeId}`).send({ doc: { ...doc, summary: lie } });
      expect(res.status, `${lie} → ${res.text}`).toBe(422);
      expect(res.body.error).toBe("fact_lock");
      expect(res.body.violations.length).toBeGreaterThan(0);
    }
    expect((await asha.put(`/api/resumes/${resumeId}`).send({ doc: "x" })).status).toBe(400);
    expect((await asha.post(`/api/resumes/${resumeId}/approve`)).status).toBeLessThan(300);
  });

  it("serves PDFs", async () => {
    pdf(await asha.get(`/api/resumes/${resumeId}/pdf`).buffer(true).parse(bin));
    pdf(await asha.get("/api/resumes/base/pdf").buffer(true).parse(bin));
    const none = await signUp();
    expect((await none.get("/api/resumes/base/pdf")).status).toBeLessThan(500);
  });

  it("validates patches", async () => {
    expect((await asha.patch(`/api/queue/${item.id}`).send({ status: "submitted" })).status).toBe(400);
    expect((await asha.patch(`/api/queue/${item.id}`).send({ checklist: { resume: "yes" } })).status).toBe(400);
    const ok = await asha.patch(`/api/queue/${item.id}`).send({ checklist: { resume: true, answers: false, opened: false, submitted: false }, answers: [{ key: "phone", question: "Phone", answer: "9876500001", source: "bank" }] });
    expect(ok.status, ok.text).toBe(200);
  });

  it("marking applied creates one application linked to the resume, plus reminders", async () => {
    for (let i = 0; i < 2; i++) expect((await asha.patch(`/api/queue/${item.id}`).send({ status: "applied" })).status).toBe(200);
    const board = await asha.get("/api/applications");
    const mine = board.body.items.filter((a: any) => a.jobId === jobId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: "applied", resumeVersionId: resumeId, views: { count: 0, lastAt: null }, emails: [], reminder: null });
    const [row] = await db.select().from(applications).where(eq(applications.id, mine[0].id));
    expect((row as any).linkToken).toEqual(expect.any(String));
    expect((row as any).linkToken.length).toBeGreaterThanOrEqual(12);
  });
});

function bin(res: any, cb: (e: Error | null, b: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
}
