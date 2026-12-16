import "./env.js";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app, makeJob, ORIGIN, profile, signUp, uid, type Agent } from "../phase1/helpers.js";
import { db } from "../../src/db/client.js";
import { applications, byokKeys, inboundEmails, profiles } from "../../src/db/schema.js";
import { decryptSecret, encryptSecret, masterKey, userApiKey } from "../../src/lib/byok.js";
import { buildIcs, computeCompanyStats, slugify } from "../../src/services/phase2.js";

const userIdOf = async (agent: Agent) => (await agent.get("/api/auth/get-session")).body.user.id as string;

async function student(institution = "Test Institute") {
  const agent = await signUp();
  const res = await agent.put("/api/profile").send({ profile: { ...profile, education: { ...profile.education, institution } }, version: 0 });
  expect(res.status, res.text).toBe(200);
  return agent;
}

describe("BYOK envelope encryption", () => {
  const master = randomBytes(32);

  it("round-trips, and each seal is different", () => {
    const a = encryptSecret("AIzaSecretValue", master);
    const b = encryptSecret("AIzaSecretValue", master);
    expect(a.secret).not.toBe(b.secret);
    expect(a.wrappedKey).not.toBe(b.wrappedKey);
    expect(decryptSecret(a, master)).toBe("AIzaSecretValue");
  });

  it("refuses tampered ciphertext, a tampered data key and the wrong master key", () => {
    const sealed = encryptSecret("AIzaSecretValue", master);
    const flip = (s: string) => {
      const [iv, tag, ct] = s.split(".");
      const bytes = Buffer.from(ct!, "base64");
      bytes[0]! ^= 1;
      return [iv, tag, bytes.toString("base64")].join(".");
    };
    expect(() => decryptSecret({ ...sealed, secret: flip(sealed.secret) }, master)).toThrow();
    expect(() => decryptSecret({ ...sealed, wrappedKey: flip(sealed.wrappedKey) }, master)).toThrow();
    expect(() => decryptSecret(sealed, randomBytes(32))).toThrow();
  });

  it("stores a key sealed, shows only the last 4, and deletes it", async () => {
    const agent = await signUp();
    const key = `AIza${"x".repeat(31)}Ab12`;
    expect((await agent.put("/api/account/byok").send({ apiKey: "sk-not-gemini" })).status).toBe(400);
    const put = await agent.put("/api/account/byok").send({ apiKey: key });
    expect(put.status, put.text).toBe(200);
    expect(JSON.stringify(put.body)).not.toContain(key);
    const me = await userIdOf(agent);
    const [row] = await db.select().from(byokKeys).where(eq(byokKeys.userId, me));
    expect(row!.secret).not.toContain(key);
    expect(row!.last4).toBe("Ab12");
    expect(await userApiKey(me)).toBe(key);
    expect(decryptSecret(row!, masterKey()!)).toBe(key);
    const acct = await agent.get("/api/account");
    expect(acct.body.byok).toMatchObject({ available: true, key: { last4: "Ab12" } });
    expect((await agent.delete("/api/account/byok")).status).toBe(204);
    expect(await userApiKey(me)).toBeNull();
  });
});

describe("deadline calendar", () => {
  it("serves an .ics only for a live token, and revoking it ends access", async () => {
    const agent = await student();
    const job = await makeJob({ deadline: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10) });
    expect((await agent.put(`/api/jobs/${job.id}/save`)).status).toBeLessThan(300);
    const { body } = await agent.post("/api/account/calendar");
    const path = new URL(body.url).pathname;
    const ics = await request(app).get(path);
    expect(ics.status).toBe(200);
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.text).toContain("BEGIN:VCALENDAR");
    expect(ics.text).toContain(job.title.replace(/,/g, "\\,"));
    expect((await request(app).get("/cal/jrc_notarealtokennotarealtoken.ics")).status).toBe(404);
    expect((await request(app).get("/cal/../../etc/passwd")).status).toBe(404);
    // A new token replaces the old one.
    await agent.post("/api/account/calendar");
    expect((await request(app).get(path)).status).toBe(404);
    await agent.delete("/api/account/calendar");
  });

  it("escapes text and folds long lines (RFC 5545)", () => {
    const ics = buildIcs([{ uid: "u1", date: "2026-12-20", title: `Apply: A, B; C\\D ${"long ".repeat(30)}`, description: "x", url: "https://example.com/x" }]);
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n /g, "")).toContain(String.raw`SUMMARY:Apply: A\, B\; C\\D long`);
  });
});

describe("Employer Responsiveness Index thresholds", () => {
  it("publishes rates only at ≥10 applications from ≥5 forwarding users", async () => {
    const company = `Quietco ${uid()}`;
    const slug = slugify(company);
    const old = new Date(Date.now() - 40 * 864e5);
    const users: string[] = [];
    for (let i = 0; i < 5; i++) users.push(await userIdOf(await signUp()));

    // 9 applications from 5 users: not enough.
    const add = async (userId: string, replied: boolean) => {
      const [a] = await db.insert(applications).values({ userId, title: "SDE", companyName: company, status: "applied", appliedAt: old }).returning();
      await db.insert(inboundEmails).values({ userId, applicationId: replied ? a!.id : null, fromAddr: "no-reply@ats.example", subject: "Update", kind: replied ? "rejection" : "other", receivedAt: new Date(old.getTime() + 3 * 864e5) });
    };
    for (let i = 0; i < 9; i++) await add(users[i % 5]!, i < 3);
    await computeCompanyStats();
    let res = await request(app).get(`/api/public/companies/${slug}`);
    expect(res.body).toEqual({ publishable: false, slug, name: company, openJobs: 0 });

    await add(users[0]!, false);
    await computeCompanyStats();
    res = await request(app).get(`/api/public/companies/${slug}`);
    expect(res.body).toMatchObject({ publishable: true, applications: 10, users: 5, replyRate: 30, ghostRate: 70, medianReplyDays: 3 });
    expect((await request(app).get("/api/public/companies")).body.items.some((c: { slug: string }) => c.slug === slug)).toBe(true);
  });

  it("ignores users who never forwarded an email (no evidence either way)", async () => {
    const company = `Silentco ${uid()}`;
    for (let i = 0; i < 12; i++) {
      const userId = await userIdOf(await signUp());
      await db.insert(applications).values({ userId, title: "SDE", companyName: company, status: "applied", appliedAt: new Date(Date.now() - 40 * 864e5) });
    }
    await computeCompanyStats();
    expect((await request(app).get(`/api/public/companies/${slugify(company)}`)).status).toBe(404);
  });
});

describe("alumni referrals", () => {
  it("needs a college, matches only the same college, and enforces the limits", async () => {
    const college = `College ${uid()}`;
    const company = `Refco ${uid()}`;
    const referrer = await student(college);
    const other = await student(`Elsewhere ${uid()}`);
    const asker = await student(college);
    const noCollege = await signUp();
    await noCollege.put("/api/profile").send({ profile: { ...profile, education: { ...profile.education, institution: "" } }, version: 0 });

    expect((await noCollege.put("/api/referrals/me").send({ companyName: company })).status).toBe(422);
    expect((await referrer.put("/api/referrals/me").send({ companyName: company, role: "SDE 2" })).status).toBe(200);
    expect((await other.put("/api/referrals/me").send({ companyName: company })).status).toBe(200);

    const jobs = await Promise.all([0, 1].map(() => makeJob({ companyName: company })));
    expect((await asker.get(`/api/referrals/available/${jobs[0]!.id}`)).body).toEqual({ count: 1, reason: null });

    const note = "Hi! I'm in the 2026 batch from our college and this role fits my React work.";
    expect((await asker.post("/api/referrals/requests").send({ jobId: jobs[0]!.id, note: "too short" })).status).toBe(400);
    const sent = await asker.post("/api/referrals/requests").send({ jobId: jobs[0]!.id, note });
    expect(sent.status, sent.text).toBe(201);
    // One per company per 30 days.
    const again = await asker.post("/api/referrals/requests").send({ jobId: jobs[1]!.id, note });
    expect(again.status).toBe(429);
    expect(again.body.error).toBe("company_cooldown");

    // Only the same-college referrer sees it; the other one gets nothing.
    expect((await referrer.get("/api/referrals")).body.incoming).toHaveLength(1);
    expect((await other.get("/api/referrals")).body.incoming).toHaveLength(0);
    // Only the addressee can answer, and only once.
    expect((await other.post(`/api/referrals/requests/${sent.body.id}/answer`).send({ status: "referred" })).status).toBe(404);
    expect((await referrer.post(`/api/referrals/requests/${sent.body.id}/answer`).send({ status: "reported" })).status).toBe(204);
    expect((await referrer.post(`/api/referrals/requests/${sent.body.id}/answer`).send({ status: "referred" })).status).toBe(404);
    // A reported request disappears for the referrer and reads as declined to the asker.
    expect((await referrer.get("/api/referrals")).body.incoming).toHaveLength(0);
    expect((await asker.get("/api/referrals")).body.outgoing[0].status).toBe("declined");
  });

  it("caps pending requests at 5", async () => {
    const college = `College ${uid()}`;
    const asker = await student(college);
    for (let i = 0; i < 6; i++) {
      const company = `Capco ${uid()}`;
      const ref = await student(college);
      await ref.put("/api/referrals/me").send({ companyName: company });
      const job = await makeJob({ companyName: company });
      const res = await asker.post("/api/referrals/requests").send({ jobId: job.id, note: "Hello, I'd be grateful for a referral to this role please." });
      expect(res.status, res.text).toBe(i < 5 ? 201 : 429);
    }
  });
});

describe("privacy: export and delete", () => {
  it("exports the user's own data and deletes the account only with the exact phrase", async () => {
    const agent = await student();
    const me = await userIdOf(agent);
    const exp = await agent.get("/api/account/export");
    expect(exp.status).toBe(200);
    expect(exp.headers["content-disposition"]).toContain("attachment");
    expect(exp.body.profile.data.fullName).toBe(profile.fullName);
    expect(JSON.stringify(exp.body)).not.toMatch(/password|tokenHash|wrappedKey/i);

    expect((await agent.delete("/api/account").send({ confirm: "yes" })).status).toBe(400);
    expect((await agent.delete("/api/account").send({ confirm: "delete my account" })).status).toBe(204);
    expect(await db.select().from(profiles).where(eq(profiles.userId, me))).toHaveLength(0);
    expect((await agent.get("/api/profile")).status).toBe(401);
  });
});

describe("live board updates (SSE over LISTEN/NOTIFY)", () => {
  it("sends 'changed' to the user's stream when their board changes", async () => {
    // A raw sign-up so the session cookie can be handed to fetch (supertest can't stream SSE).
    const signed = await request(app).post("/api/auth/sign-up/email").set("origin", ORIGIN).send({ email: `sse-${uid()}@example.test`, password: "test-password-123", name: "SSE" });
    const cookie = (signed.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    const agent = request.agent(app);
    const call = (r: request.Test) => r.set("cookie", cookie).set("origin", ORIGIN);
    expect((await call(agent.put("/api/profile")).send({ profile, version: 0 })).status).toBe(200);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    const ctrl = new AbortController();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/events`, { headers: { cookie }, signal: ctrl.signal });
      expect(res.status).toBe(200);
      const reader = res.body!.getReader();
      const job = await makeJob();
      // Give LISTEN a moment, then change the board.
      await new Promise((r) => setTimeout(r, 300));
      expect((await call(agent.post("/api/applications")).send({ jobId: job.id, status: "applied" })).status).toBeLessThan(300);
      let text = "";
      const deadline = Date.now() + 5000;
      while (!text.includes("event: changed") && Date.now() < deadline) {
        const { value } = await Promise.race([reader.read(), new Promise<{ value: undefined }>((r) => setTimeout(() => r({ value: undefined }), 500))]);
        if (value) text += new TextDecoder().decode(value);
      }
      expect(text).toContain("event: changed");
    } finally {
      ctrl.abort();
      server.close();
    }
  });
});
