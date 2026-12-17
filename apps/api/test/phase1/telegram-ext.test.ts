import { TELEGRAM_SECRET } from "./env.js";
import { createHash } from "node:crypto";
import request from "supertest";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, makeJob, removeJobs, profile, userWithProfile, type Agent } from "./helpers.js";
import { db, pool } from "../../src/db/client.js";

let asha: Agent;
let ravi: Agent;
beforeAll(async () => {
  asha = await userWithProfile();
  ravi = await userWithProfile("Ravi");
});
afterAll(async () => {
  await removeJobs();
  await pool.end();
});

let updateId = Date.now() % 1e9;
const hook = (body: object, secret: string | null = TELEGRAM_SECRET) => {
  const r = request(app).post("/api/telegram/webhook");
  if (secret !== null) r.set("x-telegram-bot-api-secret-token", secret);
  return r.send({ update_id: updateId++, ...body });
};
const dm = (chat: number, text: string) => ({ message: { message_id: updateId, chat: { id: chat, type: "private" }, from: { id: chat }, text } });
const linked = async (a: Agent) => (await a.get("/api/connections")).body.telegram.linked as boolean;

describe("telegram webhook", () => {
  it.each([null, "", "wrong", TELEGRAM_SECRET + "x"])("403 for secret %s", async (s) => {
    expect((await hook(dm(1, "/start abc"), s)).status).toBe(403);
  });

  it("always 200 once authenticated, whatever the body", async () => {
    for (const body of [{}, { message: null }, { message: { chat: {} } }, dm(5, "hello"), dm(5, "http://169.254.169.254/x"), { channel_post: { chat: { id: -1, type: "channel" }, text: "https://boards.greenhouse.io/x/jobs/1" } }]) {
      expect((await hook(body)).status, JSON.stringify(body)).toBe(200);
    }
  });

  it("links with an 8-char code, once, and unlinks", async () => {
    const res = await asha.post("/api/connections/telegram-code");
    expect(res.status, res.text).toBeLessThan(300);
    expect(res.body.code).toHaveLength(8);
    const ttl = new Date(res.body.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(14 * 60_000);
    expect(ttl).toBeLessThanOrEqual(15 * 60_000 + 5000);
    expect(await linked(asha)).toBe(false);
    await hook(dm(777001, `/start ${res.body.code}`));
    expect(await linked(asha)).toBe(true);
    await hook(dm(777002, `/start ${res.body.code}`)); // code reuse by another chat
    const r: any = await db.execute(sql`select telegram_chat_id from connections where telegram_chat_id = '777002'`);
    expect(r.rows).toHaveLength(0);
    expect((await asha.delete("/api/connections/telegram")).status).toBeLessThan(300);
    expect(await linked(asha)).toBe(false);
  });

  it("rejects an expired code", async () => {
    const res = await ravi.post("/api/connections/telegram-code");
    await db.execute(sql`update connections set telegram_link_expires_at = now() - interval '1 minute' where telegram_link_code = ${res.body.code}`);
    await hook(dm(777003, `/start ${res.body.code}`));
    expect(await linked(ravi)).toBe(false);
  });
});

describe("extension API", () => {
  const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
  const mint = async (a: Agent) => {
    const res = await a.post("/api/connections/extension-token");
    expect(res.status, res.text).toBeLessThan(300);
    return res.body.token as string;
  };

  it("stores only the hash, replaces older tokens, and revokes", async () => {
    const t1 = await mint(asha);
    expect(t1.length).toBeGreaterThanOrEqual(24);
    const hash = createHash("sha256").update(t1).digest("hex");
    const r: any = await db.execute(sql`select * from connections where extension_token_hash = ${hash}`);
    expect(r.rows).toHaveLength(1);
    expect(JSON.stringify(r.rows)).not.toContain(t1);
    const conn = await asha.get("/api/connections");
    expect(conn.body.extension.hasToken).toBe(true);
    expect(conn.text).not.toContain(t1);

    const q = "/api/ext/autofill?url=https%3A%2F%2Fexample.com";
    expect((await request(app).get(q).set(bearer(t1))).status).toBe(200);
    const t2 = await mint(asha);
    expect((await request(app).get(q).set(bearer(t1))).status).toBe(401);
    expect((await request(app).get(q).set(bearer(t2))).status).toBe(200);
    await asha.delete("/api/connections/extension-token");
    expect((await request(app).get(q).set(bearer(t2))).status).toBe(401);
  });

  it.each([["get", "/api/ext/autofill?url=x"], ["get", "/api/ext/resume.pdf?url=x"], ["post", "/api/ext/applied"]] as const)("%s %s needs the token, not a session", async (m, path) => {
    expect((await request(app)[m](path)).status).toBe(401);
    expect((await request(app)[m](path).set(bearer("nope"))).status).toBe(401);
    expect((await request(app)[m](path).set({ authorization: "Bearer " })).status).toBe(401);
    expect((await asha[m](path)).status).toBe(401);
  });

  it("autofills only the token owner's profile and marks applied idempotently", async () => {
    const job = await makeJob();
    const token = await mint(asha);
    const res = await request(app).get(`/api/ext/autofill?url=${encodeURIComponent(job.applyUrl)}`).set(bearer(token));
    expect(res.status, res.text).toBe(200);
    expect(res.body.jobId).toBe(job.id);
    expect(res.body.fields).toMatchObject({ fullName: profile.fullName, firstName: "Asha", lastName: "Rao", batch: 2026 });
    expect(res.body.fields.email).toContain("@example.test");
    expect(Object.keys(res.body.fields)).not.toEqual(expect.arrayContaining(["gender"]));

    const post = () => request(app).post("/api/ext/applied").set(bearer(token)).send({ url: job.applyUrl });
    for (const r of [await post(), await post()]) expect(r.status, r.text).toBeLessThan(300);
    const mine = (await asha.get("/api/applications")).body.items.filter((a: any) => a.jobId === job.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].status).toBe("applied");
    const events = (await asha.get(`/api/applications/${mine[0].id}/events`)).body.items;
    expect(JSON.stringify(events)).toContain("extension");
    expect((await ravi.get("/api/applications")).body.items.filter((a: any) => a.jobId === job.id)).toEqual([]);

    const pdf = await request(app).get(`/api/ext/resume.pdf?url=${encodeURIComponent(job.applyUrl)}`).set(bearer(token));
    expect(pdf.headers["content-type"]).toMatch(/application\/pdf/);
    expect((await request(app).post("/api/ext/applied").set(bearer(token)).send({})).status).toBe(400);
    expect((await request(app).post("/api/ext/applied").set(bearer(token)).send({ url: "https://unknown.example/x" })).status).toBe(404);
  });
});
