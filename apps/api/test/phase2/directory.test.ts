import "./env.js";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app, profile, signUp, uid } from "../phase1/helpers.js";
import { db } from "../../src/db/client.js";
import { careerImportRows, companies, companyDirectory } from "../../src/db/schema.js";
import { importDirectory, syncDirectory, toDirectoryRow, type DirectoryInput } from "../../src/services/directory.js";
import { assertSafeUrl, UnsafeUrlError } from "../../src/lib/safeFetch.js";

const row = (over: Partial<DirectoryInput> = {}): DirectoryInput => ({
  name: `Dirco ${uid()}`,
  careersUrl: `https://careers-${uid()}.example.com/jobs`,
  category: "Series B ($20M)",
  sector: "Cloud, B2B SaaS & DevTools",
  locations: ["Bengaluru", "Pune"],
  jobVolume: 120,
  rank: 1,
  hiresFreshers: true,
  roles: ["SWE (Java/React)", "Data"],
  extra: { "Work Model": "Hybrid", "Estimate Basis": "Benchmark (Scale & Hiring Velocity)", "Hiring Channel & Trust Signals": "Direct Portal (Lever)", "Hiring Volume Tier": "Tier 3 (100�299)" },
  ...over,
});

describe("company directory import", () => {
  it("maps a spreadsheet row onto directory fields", () => {
    const r = toDirectoryRow(row({ name: " Acme Labs " }), "test");
    expect(r).toMatchObject({
      name: "Acme Labs",
      employerType: "early_startup",
      cities: ["Bengaluru", "Pune"],
      roles: ["backend", "data", "frontend", "software"],
      atsHint: "lever",
      workModel: "Hybrid",
      volumeIsEstimate: true,
      blockedReason: null,
    });
    expect(r.extra["Hiring Volume Tier"]).toBe("Tier 3 (100–299)");
    expect(toDirectoryRow(row({ careersUrl: "https://www.linkedin.com/company/x/" }), "t").blockedReason).toMatch(/LinkedIn/);
    expect(toDirectoryRow(row({ careersUrl: null }), "t").blockedReason).toBe("No careers link.");
  });

  it("queues readable pages once, keeps blocked ones link-only, and is idempotent", async () => {
    const ok = row();
    const blocked = row({ careersUrl: "https://in.linkedin.com/company/blocked" });
    const first = await importDirectory([ok, blocked], [{ type: "Job Board", name: "Example board", url: "https://board.example.com" }], "test");
    expect(first).toMatchObject({ companies: 2, queued: 1, blocked: 1, resources: 1 });
    const again = await importDirectory([ok, blocked], [], "test");
    expect(again.queued).toBe(0);

    const rows = await db.select().from(companyDirectory).where(inArray(companyDirectory.name, [ok.name, blocked.name]));
    const byName = new Map(rows.map((r) => [r.name, r]));
    expect(byName.get(blocked.name)).toMatchObject({ discovery: "blocked", importRowId: null });
    expect(byName.get(ok.name)?.importRowId).toBeTruthy();
  });

  it("copies discovery results back and sets poll frequency from hiring volume", async () => {
    const big = row({ jobVolume: 1500 });
    await importDirectory([big], [], "test");
    const [d] = await db.select().from(companyDirectory).where(eq(companyDirectory.name, big.name));
    const [co] = await db.insert(companies).values({ name: big.name, ats: "lever", token: `tok-${uid()}` }).returning();
    await db.update(careerImportRows).set({ status: "tracked", companyId: co!.id }).where(eq(careerImportRows.id, d!.importRowId!));
    await syncDirectory();
    const [after] = await db.select().from(companyDirectory).where(eq(companyDirectory.id, d!.id));
    expect(after).toMatchObject({ companyId: co!.id, discovery: "tracked" });
    const [c2] = await db.select().from(companies).where(eq(companies.id, co!.id));
    expect(c2!.pollMinutes).toBe(30);
  });
});

describe("directory API", () => {
  it("filters publicly by city, role, type and fresher focus", async () => {
    const tag = uid();
    await importDirectory(
      [
        row({ name: `Kochi Data ${tag}`, locations: ["Kochi"], roles: ["Data Science"], category: "India GCC / MNC" }),
        row({ name: `Kochi Mid ${tag}`, locations: ["Kochi"], roles: ["Data"], hiresFreshers: false }),
      ],
      [],
      "test",
    );
    const res = await request(app).get(`/api/public/directory?q=${tag}&city=Kochi&role=data&freshers=1`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual([`Kochi Data ${tag}`]);
    expect(res.body.items[0]).toMatchObject({ employerType: "gcc_mnc", tracked: false, openJobs: 0 });
    expect((await request(app).get(`/api/public/directory?type=nonsense`)).status).toBe(400);
  });

  it("suggests companies that fit the student's roles and cities", async () => {
    const tag = uid();
    await importDirectory([row({ name: `Mysuru Backend ${tag}`, locations: ["Mysuru"], roles: ["Backend (Go)"], jobVolume: 9000 })], [], "test");
    const agent = await signUp();
    await agent.put("/api/profile").send({ profile: { ...profile, preferences: { ...profile.preferences, roles: ["Backend Engineer"], locations: ["Mysore"] } }, version: 0 });
    const res = await agent.get("/api/directory/suggestions");
    expect(res.status).toBe(200);
    const hit = res.body.items.find((i: { name: string }) => i.name === `Mysuru Backend ${tag}`);
    expect(hit.match.reasons).toEqual(["Hires for backend", "In Mysuru", "Hires freshers"]);
    expect((await request(app).get("/api/directory/suggestions")).status).toBe(401);
  });
});

describe("sites the app never reads", () => {
  it("safeFetch refuses LinkedIn, Naukri and Indeed before any request", () => {
    for (const u of ["https://www.linkedin.com/jobs/view/1", "https://www.naukri.com/x", "https://in.indeed.com/viewjob"]) {
      expect(() => assertSafeUrl(u)).toThrow(UnsafeUrlError);
    }
    expect(() => assertSafeUrl("https://boards.greenhouse.io/acme")).not.toThrow();
  });
});
