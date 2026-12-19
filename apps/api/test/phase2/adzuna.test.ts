import "./adzuna-env.js";
import { eq, inArray, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, makeJob, removeJobs, uid, userWithProfile } from "../phase1/helpers.js";
import { db, pool } from "../../src/db/client.js";
import { jobs } from "../../src/db/schema.js";
import { ADZUNA_QUERIES, ingestAdzuna, normalizeAdzuna, type AdzunaJob } from "../../src/services/adzuna.js";
import { preferOfficial } from "../../src/services/feed.js";
import { clearPublicCache } from "../../src/routes/integrations.js";

const wipe = () => db.delete(jobs).where(eq(jobs.source, "adzuna"));
beforeAll(wipe);
afterAll(async () => {
  await wipe();
  await removeJobs();
  await pool.end();
});

const ad = (over: Partial<AdzunaJob> = {}): AdzunaJob => ({
  id: uid(),
  title: "<strong>Junior</strong> Software Developer",
  description: "Freshers welcome. Python and SQL \u2026",
  redirect_url: "https://www.adzuna.in/land/ad/1",
  created: new Date().toISOString(),
  company: { display_name: `Adco ${uid()}` },
  location: { display_name: "Pune, Maharashtra" },
  category: { label: "IT Jobs", tag: "it-jobs" },
  ...over,
});
const reply = (results: AdzunaJob[], status = 200) => new Response(JSON.stringify({ results }), { status });

describe("adzuna ingestion", () => {
  it("stores an ad once when several queries return it, as an India fresher job with no false scam flag", async () => {
    const a = ad();
    const r = await ingestAdzuna(async () => reply([a]), { delayMs: 0 });
    expect(r).toMatchObject({ calls: ADZUNA_QUERIES.length, stored: 1, stopped: null });
    const rows = await db.select().from(jobs).where(eq(jobs.externalId, String(a.id)));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Junior Software Developer", trust: "partner", isIndia: true, isTech: true, isEntry: true, hidden: false });
    expect(rows[0]!.scam?.level).toBe("ok");
  });

  it("still hides an ad that asks for money", async () => {
    const a = ad({ description: "Freshers welcome. Pay a refundable security deposit of Rs 2000 to join." });
    await ingestAdzuna(async () => reply([a]), { delayMs: 0, maxCalls: 1 });
    const [row] = await db.select().from(jobs).where(eq(jobs.externalId, String(a.id)));
    expect(row!.hidden).toBe(true);
  });

  it("covers every query before paging deeper, and stays inside the call budget", async () => {
    const pages: string[] = [];
    const full = async (u: any) => {
      pages.push(new URL(u).pathname.split("/").pop()!);
      return reply(Array.from({ length: 50 }, () => ({ ...ad(), title: "" })));
    };
    const n = ADZUNA_QUERIES.length;
    const r = await ingestAdzuna(full as typeof fetch, { delayMs: 0, maxCalls: n + 2 });
    expect(r).toMatchObject({ calls: n + 2, stopped: "call budget used" });
    expect(pages.slice(0, n).every((p) => p === "1")).toBe(true);
    expect(pages.slice(n)).toEqual(["2", "2"]);
  });

  it("stops at once on a bad key or a used-up quota", async () => {
    for (const status of [401, 429]) expect(await ingestAdzuna(async () => reply([], status), { delayMs: 0 })).toMatchObject({ calls: 1, stopped: `HTTP ${status}` });
  });

  it("closes ads that haven't been seen for three weeks, and only Adzuna's", async () => {
    const old = await makeJob({ source: "adzuna", dedupeKey: `adzuna:adzuna:${uid()}` });
    const board = await makeJob();
    await db.update(jobs).set({ lastSeenAt: sql`now() - interval '22 days'` }).where(inArray(jobs.id, [old.id, board.id]));
    await ingestAdzuna(async () => reply([]), { delayMs: 0, maxCalls: 1 });
    const rows = await db.select({ id: jobs.id, closedAt: jobs.closedAt }).from(jobs).where(inArray(jobs.id, [old.id, board.id]));
    expect(rows.find((r) => r.id === old.id)!.closedAt).not.toBeNull();
    expect(rows.find((r) => r.id === board.id)!.closedAt).toBeNull();
  });

  it("skips ads without a usable link", () => {
    expect(normalizeAdzuna([ad({ redirect_url: "javascript:alert(1)" }), ad()])).toHaveLength(1);
  });
});

describe("adzuna ads in the app", () => {
  it("prefers the company's own posting over the partner copy", () => {
    const rows = [
      { source: "adzuna", companyName: "Acme India Pvt Ltd", title: "SDE - I" },
      { source: "lever", companyName: "Acme", title: "SDE I" },
      { source: "adzuna", companyName: "Other", title: "SDE I" },
    ];
    expect(preferOfficial(rows).map((r) => `${r.source}:${r.companyName}`)).toEqual(["lever:Acme", "adzuna:Other"]);
  });

  it("shows ads in the signed-in feed, but not on the public pages", async () => {
    const title = `Junior Python Developer ${uid()}`;
    await makeJob({ source: "adzuna", title, dedupeKey: `adzuna:adzuna:${uid()}` });
    const user = await userWithProfile();
    const feed = await user.get(`/api/jobs/feed?bucket=all&q=${encodeURIComponent(title)}`);
    expect(feed.body.items).toHaveLength(1);
    expect(feed.body.items[0].source).toBe("adzuna");
    clearPublicCache();
    const pub = await request(app).get("/api/public/jobs");
    expect(pub.body.items.some((j: any) => j.title === title)).toBe(false);
  });
});
