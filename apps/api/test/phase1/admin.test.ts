import { ADMIN_EMAIL } from "./env.js";
import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, makeJob, removeJobs, signUp, uid, userWithProfile, type Agent } from "./helpers.js";
import { db, pool } from "../../src/db/client.js";
import { careerImportRows, careerImports, companyDirectory, jobs } from "../../src/db/schema.js";

let admin: Agent;
let user: Agent;
beforeAll(async () => {
  admin = await signUp(ADMIN_EMAIL);
  user = await userWithProfile();
});
afterAll(async () => {
  await removeJobs();
  await pool.end();
});

const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const UUID = "00000000-0000-4000-8000-000000000000";
const csv = (s: string) => Buffer.from(s, "utf8");

describe("admin endpoints are admin-only", () => {
  it.each([
    ["get", "/api/admin/imports"],
    ["post", "/api/admin/imports"],
    ["post", "/api/admin/directory"],
    ["get", `/api/admin/imports/1`],
    ["post", `/api/admin/imports/1/retry`],
    ["get", "/api/admin/drives"],
    ["post", "/api/admin/drives"],
    ["patch", `/api/admin/drives/${UUID}`],
    ["delete", `/api/admin/drives/${UUID}`],
    ["get", "/api/admin/telegram-sources"],
    ["post", "/api/admin/telegram-sources"],
    ["get", "/api/admin/scam-review"],
    ["patch", `/api/admin/jobs/${UUID}`],
  ] as const)("%s %s → 401 anonymous, 403 non-admin", async (m, path) => {
    expect((await request(app)[m](path)).status).toBe(401);
    expect((await user[m](path)).status).toBe(403);
  });
});

describe("career imports", () => {
  let id: string;
  it("creates an import from CSV, finding the header row and fixing bare domains", async () => {
    const file = csv(`My list of companies,,\n,,\nOrganisation,Career Page,Notes\nAcme,acme${uid()}.example/careers,x\nGlobex,https://boards.greenhouse.io/globex${uid()},\nNoUrl,not a url,\n`);
    const res = await admin.post("/api/admin/imports").attach("file", file, "companies.csv");
    expect(res.status, res.text).toBe(201);
    expect(res.body.total).toBe(3);
    expect(res.body.invalid).toBe(1);
    id = res.body.id;

    const detail = await admin.get(`/api/admin/imports/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.rows).toHaveLength(3);
    const acme = detail.body.rows.find((r: any) => r.companyName === "Acme");
    expect(acme.url).toMatch(/^https:\/\/acme/);
    expect(acme.status).toBe("pending");
    expect(detail.body.rows.find((r: any) => r.companyName === "NoUrl").status).toBe("invalid");

    const list = await admin.get("/api/admin/imports");
    const item = list.body.items.find((i: any) => i.id === id);
    expect(item).toMatchObject({ fileName: "companies.csv", total: 3 });
    expect(item.counts.pending).toBe(2);
  });

  it("retry resets only failed and no_jobs rows", async () => {
    const res = await admin.post(`/api/admin/imports/${id}/retry`);
    expect(res.status, res.text).toBeLessThan(300);
    const detail = await admin.get(`/api/admin/imports/${id}`);
    expect(detail.body.rows.filter((r: any) => r.status === "invalid")).toHaveLength(1);
  });

  it("rejects bad uploads", async () => {
    expect((await admin.post("/api/admin/imports")).status).toBe(400);
    const noHeader = await admin.post("/api/admin/imports").attach("file", csv("a,b\n1,2\n"), "x.csv");
    expect(noHeader.status, noHeader.text).toBeGreaterThanOrEqual(400);
    expect(noHeader.status).toBeLessThan(500);
    const wrongType = await admin.post("/api/admin/imports").attach("file", Buffer.from("%PDF-1.4"), "x.pdf");
    expect(wrongType.status).toBeGreaterThanOrEqual(400);
    expect(wrongType.status).toBeLessThan(500);
    const junk = await admin.post("/api/admin/imports").attach("file", Buffer.from("not a zip"), "x.xlsx");
    expect(junk.status, junk.text).toBeGreaterThanOrEqual(400);
    expect(junk.status).toBeLessThan(500);
  });

  it("enforces the 2 MB and 2,000 row limits", async () => {
    const rows = (n: number) => csv("company,url\n" + Array.from({ length: n }, (_, i) => `C${i},https://c${i}.example`).join("\n"));
    const many = await admin.post("/api/admin/imports").attach("file", rows(2001), "many.csv");
    expect([400, 413, 422]).toContain(many.status);
    const big = await admin.post("/api/admin/imports").attach("file", csv("company,url\nA," + "x".repeat(2.1 * 1024 * 1024)), "big.csv");
    expect([400, 413, 422]).toContain(big.status);
  });
});

describe("drives", () => {
  const body = (title: string, closes: string | null, extra = {}) => ({
    companyName: "Testco", title, officialUrl: "https://testco.example/drive", batches: [2026], eligibility: "B.Tech 2026",
    registrationOpens: day(-5), registrationCloses: closes, examDate: null, ...extra,
  });

  it("requires https", async () => {
    const res = await admin.post("/api/admin/drives").send(body("http drive", day(5), { officialUrl: "http://testco.example/drive" }));
    expect(res.status, res.text).toBe(400);
    const js = await admin.post("/api/admin/drives").send(body("js drive", day(5), { officialUrl: "javascript:alert(1)" }));
    expect(js.status).toBe(400);
  });

  it("CRUD, and users see open drives soonest first with eligibility", async () => {
    const tag = uid();
    const make = async (t: string, closes: string | null, extra = {}) => {
      const r = await admin.post("/api/admin/drives").send(body(`${tag} ${t}`, closes, extra));
      expect(r.status, r.text).toBe(201);
      return r.body;
    };
    const later = await make("later", day(20));
    await make("soon", day(2), { batches: [2023] });
    await make("past", day(-1));
    await make("today", day(0));
    await make("open-ended", null);

    const res = await user.get("/api/drives");
    expect(res.status, res.text).toBe(200);
    const mine = res.body.items.filter((d: any) => d.title.startsWith(tag));
    expect(mine.map((d: any) => d.title.slice(9))).toEqual(["today", "soon", "later", "open-ended"]);
    expect(mine.find((d: any) => d.title.endsWith("later")).eligible).toBe(true);
    expect(mine.find((d: any) => d.title.endsWith("soon")).eligible).toBe(false);
    expect((await request(app).get("/api/drives")).status).toBe(401);

    const patched = await admin.patch(`/api/admin/drives/${later.id}`).send({ title: `${tag} renamed` });
    expect(patched.status, patched.text).toBe(200);
    expect(patched.body.title).toBe(`${tag} renamed`);
    expect((await admin.patch(`/api/admin/drives/${later.id}`).send({ officialUrl: "http://x.example" })).status).toBe(400);
    expect((await admin.delete(`/api/admin/drives/${later.id}`)).status).toBeLessThan(300);
    const after = await admin.get("/api/admin/drives");
    expect(after.body.items.map((d: any) => d.id)).not.toContain(later.id);
  });
});

describe("telegram sources", () => {
  it("CRUD with a unique chat id", async () => {
    const chatId = `-100${Date.now()}`;
    const a = await admin.post("/api/admin/telegram-sources").send({ chatId, title: "Freshers channel" });
    expect(a.status, a.text).toBe(201);
    const dup = await admin.post("/api/admin/telegram-sources").send({ chatId, title: "again" });
    expect(dup.status, dup.text).toBeLessThan(500);
    const list = await admin.get("/api/admin/telegram-sources");
    expect(list.body.items.filter((s: any) => s.chatId === chatId)).toHaveLength(1);
    const off = await admin.patch(`/api/admin/telegram-sources/${a.body.id}`).send({ enabled: false });
    expect(off.body.enabled).toBe(false);
    expect((await admin.delete(`/api/admin/telegram-sources/${a.body.id}`)).status).toBeLessThan(300);
    expect((await admin.post("/api/admin/telegram-sources").send({})).status).toBe(400);
  });
});

describe("scam review and hiding", () => {
  it("lists flagged and community jobs; hiding removes a job from the feed", async () => {
    const flagged = await makeJob({ scam: { level: "caution", score: 40, reasons: ["short link"] } } as any);
    const community = await makeJob({ trust: "community" } as any);
    const clean = await makeJob({ scam: { level: "ok", score: 0, reasons: [] } } as any);
    const res = await admin.get("/api/admin/scam-review");
    expect(res.status, res.text).toBe(200);
    const ids = res.body.items.map((j: any) => j.id);
    expect(ids).toEqual(expect.arrayContaining([flagged.id, community.id]));
    expect(ids).not.toContain(clean.id);

    expect((await admin.patch(`/api/admin/jobs/${clean.id}`).send({ hidden: "yes" })).status).toBe(400);
    const h = await admin.patch(`/api/admin/jobs/${clean.id}`).send({ hidden: true });
    expect(h.status, h.text).toBeLessThan(300);
    const feed = await user.get("/api/jobs/feed");
    expect(feed.body.items.map((j: any) => j.id)).not.toContain(clean.id);
    const [row] = await db.select().from(jobs).where(eq(jobs.id, clean.id));
    expect((row as any).hidden).toBe(true);
    expect((await admin.patch(`/api/admin/jobs/${UUID}`).send({ hidden: true })).status).toBe(404);
  });
});

describe("company directory upload", () => {
  it("stores the file once and queues each readable careers page, linked to its queue row", async () => {
    const name = `Dirfile ${uid()}`;
    const file = csv(JSON.stringify({ source: "test-upload", companies: [{ name, careersUrl: `https://careers-${uid()}.example.com/jobs` }, { name: `${name} B`, careersUrl: null }], resources: [] }));
    const res = await admin.post("/api/admin/directory").attach("file", file, "directory.json");
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ companies: 2, queued: 1, blocked: 1 });
    const [d] = await db.select().from(companyDirectory).where(eq(companyDirectory.name, name));
    const [r] = await db.select().from(careerImportRows).where(eq(careerImportRows.id, d!.importRowId!));
    expect(r).toMatchObject({ importId: res.body.importId, companyName: name });
    const again = await admin.post("/api/admin/directory").attach("file", file, "directory.json");
    expect(again.body.queued).toBe(0);
    await db.delete(careerImports).where(eq(careerImports.id, res.body.importId));
    await db.delete(companyDirectory).where(eq(companyDirectory.source, "test-upload"));
  });

  it("refuses a file that isn't the directory export", async () => {
    expect((await admin.post("/api/admin/directory").attach("file", csv("{oops"), "x.json")).status).toBe(422);
    expect((await admin.post("/api/admin/directory").attach("file", csv('{"companies":[]}'), "x.json")).status).toBe(400);
    expect((await admin.post("/api/admin/directory")).status).toBe(400);
  });
});
