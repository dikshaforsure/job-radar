import { INBOUND_SECRET } from "./env.js";
import { createHmac } from "node:crypto";
import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, makeJob, removeJobs, uid, userWithProfile, type Agent } from "./helpers.js";
import { db, pool } from "../../src/db/client.js";
import { applications } from "../../src/db/schema.js";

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

const now = () => Math.floor(Date.now() / 1000);
/** Sign `raw`, send `sent` (defaults to raw). */
function deliver(body: unknown, o: { secret?: string; ts?: number | string; sent?: string; sig?: string | null } = {}) {
  const raw = JSON.stringify(body);
  const ts = String(o.ts ?? now());
  const sig = o.sig === undefined ? "sha256=" + createHmac("sha256", o.secret ?? INBOUND_SECRET).update(`${ts}.${raw}`).digest("hex") : o.sig;
  const req = request(app).post("/api/inbound/email").set("content-type", "application/json").set("x-jobradar-timestamp", ts);
  if (sig !== null) req.set("x-jobradar-signature", sig);
  return req.send(o.sent ?? raw);
}
const msg = (to: string, over = {}) => ({ to, from: "careers@acmemail.com", subject: "Your application", text: "Unfortunately, we will not be moving forward with your application.", messageId: `<${uid()}@t>`, ...over });

async function inboxOf(a: Agent): Promise<string> {
  const res = await a.get("/api/connections");
  expect(res.status, res.text).toBe(200);
  expect(res.body.inboxAddress).toEqual(expect.any(String));
  return res.body.inboxAddress;
}
async function track(a: Agent, companyName: string) {
  const job = await makeJob({ companyName });
  const res = await a.post("/api/applications").send({ jobId: job.id });
  expect(res.status).toBe(201);
  return res.body.id as string;
}
const card = async (a: Agent, id: string) => (await a.get("/api/applications")).body.items.find((x: any) => x.id === id);

describe("inbound email authentication", () => {
  it("accepts a correctly signed message for an unknown inbox with 202 and no leak", async () => {
    const res = await deliver(msg("nobody-zzz@in.example.test"));
    expect(res.status, res.text).toBe(202);
    expect(res.body.applicationId ?? null).toBeNull();
  });

  it.each([
    ["no signature", { sig: null }],
    ["garbage signature", { sig: "sha256=abc" }],
    ["non-hex signature of the right length", { sig: "sha256=" + "z".repeat(64) }],
    ["wrong secret", { secret: "wrong" }],
    ["stale timestamp", { ts: now() - 6 * 60 }],
    ["future timestamp", { ts: now() + 6 * 60 }],
    ["non-numeric timestamp", { ts: "soon" }],
  ])("rejects %s", async (_n, o) => {
    const res = await deliver(msg("x@in.example.test"), o as any);
    expect([401, 403]).toContain(res.status);
  });

  it("rejects a tampered body", async () => {
    const body = msg("x@in.example.test");
    const res = await deliver(body, { sent: JSON.stringify({ ...body, subject: "Offer!" }) });
    expect([401, 403]).toContain(res.status);
  });

  it("rejects a captured signature replayed with a fresh timestamp", async () => {
    const body = msg("x@in.example.test");
    const sig = "sha256=" + createHmac("sha256", INBOUND_SECRET).update(`${now() - 3600}.${JSON.stringify(body)}`).digest("hex");
    expect((await deliver(body, { sig })).status).toBe(401);
  });

  it("validates a signed but malformed body", async () => {
    expect((await deliver({ to: "x@in.example.test" })).status).toBe(400);
  });
});

describe("inbound email handling", () => {
  it("moves the matching card, records evidence, and is idempotent per messageId", async () => {
    const id = await track(asha, "Acmemail");
    const m = msg(await inboxOf(asha));
    const res = await deliver(m);
    expect(res.status, res.text).toBe(200);
    expect(res.body).toMatchObject({ kind: "rejection", applicationId: id });
    expect(res.body.moved).toBeTruthy();
    const again = await deliver(m);
    expect(again.status, again.text).toBeLessThan(300);
    const c = await card(asha, id);
    expect(c.status).toBe("rejected");
    expect(c.emails).toHaveLength(1);
    expect(c.emails[0]).toMatchObject({ kind: "rejection", subject: m.subject, evidence: expect.stringContaining("moving forward") });
  });

  it("only ever touches the inbox owner's applications", async () => {
    const hers = await track(asha, "Globexmail");
    const res = await deliver(msg(await inboxOf(ravi), { from: "hr@globexmail.com" }));
    expect(res.status).toBe(200);
    expect(res.body.applicationId).toBeNull();
    expect((await card(asha, hers)).status).toBe("applied");
    expect((await inboxOf(ravi))).not.toBe(await inboxOf(asha));
  });

  it("records a concurrently redelivered message once", async () => {
    const id = await track(asha, "Hoolimail");
    const m = msg(await inboxOf(asha), { from: "hr@hoolimail.com" });
    const rs = await Promise.all([deliver(m), deliver(m), deliver(m)]);
    expect(rs.map((r) => r.status).filter((c) => c >= 300)).toEqual([]);
    expect((await card(asha, id)).emails).toHaveLength(1);
    const events = (await asha.get(`/api/applications/${id}/events`)).body.items;
    expect(events.filter((e: any) => e.type === "email")).toHaveLength(1);
  });

  it("never moves a card backwards from offer", async () => {
    const id = await track(asha, "Initechmail");
    await db.update(applications).set({ status: "offer" }).where(eq(applications.id, id));
    await deliver(msg(await inboxOf(asha), { from: "hr@initechmail.com" }));
    expect((await card(asha, id)).status).toBe("offer");
  });
});
