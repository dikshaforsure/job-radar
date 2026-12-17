import "./env.js";
import request from "supertest";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, makeJob, removeJobs, userWithProfile, type Agent } from "./helpers.js";
import { db, pool } from "../../src/db/client.js";
import { applications } from "../../src/db/schema.js";

let asha: Agent;
let ravi: Agent;
let appId = "";
let token = "";
beforeAll(async () => {
  asha = await userWithProfile();
  ravi = await userWithProfile("Ravi");
  const job = await makeJob();
  appId = (await asha.post("/api/applications").send({ jobId: job.id })).body.id;
  const [row] = await db.select().from(applications).where(eq(applications.id, appId));
  token = (row as any).linkToken;
});
afterAll(async () => {
  await removeJobs();
  await pool.end();
});

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const view = (ip: string, ua = UA) => request(app).get(`/r/${token}`).set("x-forwarded-for", ip).set("user-agent", ua);
const views = async () => (await asha.get("/api/applications")).body.items.find((a: any) => a.id === appId).views;

describe("/r/:token", () => {
  it("serves the PDF without a session and counts views with dedupe", async () => {
    const res = await view("203.0.113.1");
    expect(res.status, res.text).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    expect((await views()).count).toBe(1);
    await view("203.0.113.1");
    expect((await views()).count).toBe(1);
    await view("203.0.113.2");
    expect((await views()).count).toBe(2);
    expect((await views()).lastAt).toBeTruthy();
  });

  it.each(["Googlebot/2.1 (+http://www.google.com/bot.html)", "facebookexternalhit/1.1", "Slackbot-LinkExpanding 1.0", "WhatsApp/2.23", "curl/8.0 (bot)"])("skips bot %s", async (ua) => {
    const before = (await views()).count;
    await view("198.51.100.9", ua);
    expect((await views()).count).toBe(before);
  });

  it("counts the same IP again after 30 minutes", async () => {
    const before = (await views()).count;
    await db.execute(sql`update resume_views set viewed_at = viewed_at - interval '31 minutes' where application_id = ${appId}`);
    await view("203.0.113.1");
    expect((await views()).count).toBe(before + 1);
  });

  it("stores a hash, not the IP", async () => {
    const r: any = await db.execute(sql`select ip_hash from resume_views where application_id = ${appId}`);
    expect(r.rows.length).toBeGreaterThan(0);
    for (const row of r.rows) expect(row.ip_hash).not.toContain("203.0.113");
  });

  it("404s an unknown token and leaks nothing", async () => {
    for (const t of ["nope", "0".repeat(64), "%27%20or%201=1--"]) expect((await request(app).get(`/r/${t}`)).status).toBe(404);
  });
});

describe("outreach and reminders", () => {
  it.each(["email", "linkedin", "referral"])("drafts %s from facts only", async (kind) => {
    const res = await asha.post(`/api/applications/${appId}/outreach`).send({ kind });
    expect(res.status, res.text).toBe(200);
    expect(res.body.text.length).toBeGreaterThan(20);
    expect(res.body.text).not.toMatch(/[—–]|undefined|null|\{\{/);
    if (kind === "linkedin") expect(res.body.text.length).toBeLessThanOrEqual(300);
    if (kind === "email") expect(res.body.subject).toEqual(expect.any(String));
    if (res.body.gmailUrl) expect(res.body.gmailUrl).toMatch(/^https:\/\/mail\.google\.com\//);
  });

  it("validates and isolates", async () => {
    expect((await asha.post(`/api/applications/${appId}/outreach`).send({ kind: "sms" })).status).toBe(400);
    expect((await ravi.post(`/api/applications/${appId}/outreach`).send({ kind: "email" })).status).toBe(404);
  });

  it("shows a due reminder and lets only the owner dismiss it", async () => {
    await db.execute(sql`delete from reminders where application_id = ${appId}`);
    const r: any = await db.execute(sql`insert into reminders (user_id, application_id, kind, due_at)
      select user_id, id, 'follow_up_5', now() - interval '1 hour' from applications where id = ${appId} returning id`);
    const id = r.rows[0].id;
    const shown = async () => (await asha.get("/api/applications")).body.items.find((a: any) => a.id === appId).reminder;
    expect(await shown()).toMatchObject({ kind: "follow_up_5" });
    expect((await ravi.post(`/api/reminders/${id}/dismiss`)).status).toBe(404);
    expect(await shown()).not.toBeNull();
    expect((await asha.post(`/api/reminders/${id}/dismiss`)).status).toBeLessThan(300);
    expect(await shown()).toBeNull();
  });
});
