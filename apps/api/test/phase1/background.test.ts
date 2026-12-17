import "./env.js";
import request from "supertest";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { app, makeJob, removeJobs, uid, userWithProfile, type Agent } from "./helpers.js";
import { db, pool } from "../../src/db/client.js";
import { purgeOldEmailBodies, sendDueReminders } from "../../src/services/background.js";

afterAll(async () => {
  await removeJobs();
  await pool.end();
});

async function applied(a: Agent) {
  const job = await makeJob();
  return (await a.post("/api/applications").send({ jobId: job.id })).body.id as string;
}
const due = (appId: string, kind = "follow_up_5") =>
  db.execute(sql`insert into reminders (user_id, application_id, kind, due_at) select user_id, id, ${kind}, now() - interval '1 hour' from applications where id = ${appId}
    on conflict (application_id, kind) do update set due_at = excluded.due_at, sent_at = null, dismissed_at = null`);
const row = async (appId: string) => (await db.execute<any>(sql`select sent_at, dismissed_at from reminders where application_id = ${appId} and kind = 'follow_up_5'`)).rows[0];

describe("reminders job", () => {
  it("sends for quiet 'applied' cards once, and expires the rest", async () => {
    const a = await userWithProfile();
    const quiet = await applied(a);
    const moved = await applied(a);
    const heard = await applied(a);
    for (const id of [quiet, moved, heard]) await due(id);
    await a.patch(`/api/applications/${moved}`).send({ status: "interview" });
    await db.execute(sql`update applications set last_signal_at = applied_at + interval '2 days' where id = ${heard}`);
    await sendDueReminders();
    expect((await row(quiet)).sent_at).toBeTruthy();
    for (const id of [moved, heard]) {
      expect((await row(id)).sent_at).toBeNull();
      expect((await row(id)).dismissed_at).toBeTruthy();
    }
    const first = (await row(quiet)).sent_at;
    await sendDueReminders();
    expect((await row(quiet)).sent_at).toEqual(first);
  });
});

describe("retention job", () => {
  it("nulls only bodies older than 30 days", async () => {
    const a = await userWithProfile();
    const appId = await applied(a);
    const tag = uid();
    for (const [n, age] of [["old", 31], ["new", 29]] as const) {
      await db.execute(sql`insert into inbound_emails (user_id, from_addr, subject, received_at, kind, confidence, evidence, body)
        select user_id, 'x@y.example', ${`${tag}-${n}`}, now() - ${age} * interval '1 day', 'other', 0, '', 'secret body' from applications where id = ${appId}`);
    }
    await purgeOldEmailBodies();
    const r = (await db.execute<any>(sql`select subject, body from inbound_emails where subject like ${tag + "%"} order by subject`)).rows;
    expect(r.map((x) => x.body)).toEqual(["secret body", null]);
  });
});

describe("extension URL lookup", () => {
  it("does not confuse postings that differ only by query string", async () => {
    const a = await userWithProfile();
    const token = (await a.post("/api/connections/extension-token")).body.token;
    const base = `https://careers-${uid()}.example/apply`;
    await makeJob({ url: `${base}?job=1`, applyUrl: `${base}?job=1` });
    const second = await makeJob({ url: `${base}?job=2`, applyUrl: `${base}?job=2` });
    const res = await request(app).get(`/api/ext/autofill?url=${encodeURIComponent(`${base}?job=2`)}`).set({ authorization: `Bearer ${token}` });
    expect(res.body.jobId).toBe(second.id);
    const unknown = await request(app).post("/api/ext/applied").set({ authorization: `Bearer ${token}` }).send({ url: `${base}?job=999` });
    expect(unknown.status).toBe(404);
  });
});
