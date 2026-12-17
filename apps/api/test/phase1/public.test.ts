import { ADMIN2_EMAIL } from "./env.js";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, DESC, makeJob, removeJobs, signUp, uid } from "./helpers.js";
import { pool } from "../../src/db/client.js";

const tag = `Pub${uid()}`;
let ids: Record<string, string> = {};
beforeAll(async () => {
  const old = new Date(Date.now() - 20 * 864e5);
  const mk = async (k: string, over: object) => (ids[k] = (await makeJob({ companyName: `${tag}-${k}`, ...over } as any)).id);
  await mk("fresh", {});
  await mk("hidden", { hidden: true });
  await mk("closed", { closedAt: new Date() });
  await mk("old", { firstSeenAt: old, postedAt: old });
  await mk("foreign", { isIndia: false });
  await mk("senior", { isEntry: false });
  await mk("nontech", { isTech: false });
});
afterAll(async () => {
  await removeJobs();
  await pool.end();
});

describe("public jobs", () => {
  it("returns only open, fresh, India, tech, entry, visible jobs with limited fields", async () => {
    const res = await request(app).get("/api/public/jobs");
    expect(res.status, res.text).toBe(200);
    const mine = res.body.items.filter((j: any) => j.companyName.startsWith(tag));
    expect(mine.map((j: any) => j.companyName)).toEqual([`${tag}-fresh`]);
    for (const k of ["descriptionText", "addedBy", "scam", "rawHash", "dedupeKey", "structuredHash"]) expect(mine[0]).not.toHaveProperty(k);
  });

  it("drops a job from the public list as soon as an admin hides it", async () => {
    const admin = await signUp(ADMIN2_EMAIL);
    expect((await admin.patch(`/api/admin/jobs/${ids.fresh}`).send({ hidden: true })).status).toBeLessThan(300);
    const res = await request(app).get("/api/public/jobs");
    expect(res.body.items.map((j: any) => j.id)).not.toContain(ids.fresh);
  });

  it("survives hostile query strings", async () => {
    for (const q of ["page=-1", "page=abc", "page=1e9", "batch=abc", "city=%27%3B%20drop%20table%20jobs%3B--", "role=%25", "city=a&city=b"]) {
      expect((await request(app).get(`/api/public/jobs?${q}`)).status, q).toBeLessThan(500);
    }
  });

  it("serves facets and a sitemap", async () => {
    const f = await request(app).get("/api/public/facets");
    expect(f.status).toBe(200);
    for (const k of ["cities", "roles", "batches"]) expect(f.body).toHaveProperty(k);
    const s = await request(app).get("/api/public/sitemap.xml");
    expect(s.status).toBe(200);
    expect(s.headers["content-type"]).toMatch(/xml/);
    expect(s.text).toContain("<urlset");
  });
});

// Keep last: it burns the rate limit.
describe("public check", () => {
  const check = (body: object, ip: string) => request(app).post("/api/public/check").set("x-forwarded-for", ip).send(body);

  it("extracts structure and eligibility without a session", async () => {
    const plain = await check({ text: DESC }, "192.0.2.1");
    expect(plain.status, plain.text).toBe(200);
    expect(plain.body.structured.batches).toEqual([2025, 2026]);
    expect(plain.body.eligibility).toBeNull();
    const full = await check({ text: DESC, batch: 2023, degree: "B.Tech", cgpa: 8, cgpaScale: 10 }, "192.0.2.1");
    expect(full.body.eligibility).toBeTruthy();
    expect(JSON.stringify(full.body.eligibility)).toMatch(/2023|mismatch/);
  });

  it("validates length", async () => {
    expect((await check({ text: "a".repeat(49) }, "192.0.2.2")).status).toBe(400);
    expect((await check({ text: "a".repeat(20001) }, "192.0.2.2")).status).toBe(400);
    expect((await check({}, "192.0.2.2")).status).toBe(400);
    expect((await check({ text: DESC, batch: "x" }, "192.0.2.2")).status).toBe(400);
  });

  it("429s after 20 requests in 15 minutes, per IP", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) codes.push((await check({ text: DESC }, "192.0.2.50")).status);
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes[20]).toBe(429);
    expect((await check({ text: DESC }, "192.0.2.51")).status).toBe(200);
  });
});
