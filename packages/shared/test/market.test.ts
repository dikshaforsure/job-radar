import { describe, expect, it } from "vitest";
import { GHOST_DAYS, marketInsights, median, percentile, prepPack, responsiveness, type JobStructured } from "../src/index.js";

const now = new Date("2026-12-17T00:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe("responsiveness", () => {
  it("counts only judged applications in the rates", () => {
    const r = responsiveness(
      [
        { userId: "a", appliedAt: daysAgo(30), firstReplyAt: daysAgo(26) }, // replied in 4 days
        { userId: "b", appliedAt: daysAgo(30), firstReplyAt: null }, // ghosted
        { userId: "c", appliedAt: daysAgo(5), firstReplyAt: null }, // too recent to judge
        { userId: "d", appliedAt: daysAgo(10), firstReplyAt: daysAgo(8) }, // replied in 2 days
      ],
      now,
    );
    expect(r).toMatchObject({ applications: 4, users: 4, replied: 2, replyRate: 0.67, ghostRate: 0.33, medianDaysToReply: 3, publishable: false });
  });
  it("is publishable only at 10 applications from 5 users", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ userId: `u${i % 5}`, appliedAt: daysAgo(GHOST_DAYS + 1), firstReplyAt: null }));
    expect(responsiveness(rows, now).publishable).toBe(true);
    expect(responsiveness(rows.map((r) => ({ ...r, userId: `u${Number(r.userId.slice(1)) % 4}` })), now).publishable).toBe(false);
  });
  it("returns nulls with no data", () => {
    expect(responsiveness([], now)).toMatchObject({ replyRate: null, ghostRate: null, medianDaysToReply: null, publishable: false });
  });
});

const base: JobStructured = {
  level: "new_grad", batches: [2026], experienceYears: null, degrees: null, branches: null, minCgpa: null, maxActiveBacklogs: null,
  mustHaveSkills: ["Java", "SQL"], niceToHaveSkills: [], locations: [], mode: "unknown", jobType: "full_time",
  pay: { stipendMonthlyInr: null, ctcLpaMin: null, ctcLpaMax: null }, requiresForeignWorkAuth: false, deadline: null, ambiguities: [],
};

describe("market insights", () => {
  it("aggregates skills, pay ranges, batches and cities", () => {
    const jobs = [6, 8, 10, 12, 14].map((c, i) => ({
      structured: { ...base, mustHaveSkills: i < 3 ? ["Java", "Java", "SQL"] : ["Python"], pay: { stipendMonthlyInr: null, ctcLpaMin: c, ctcLpaMax: c + 2 }, batches: [2025 + (i % 2)] },
      city: i < 4 ? "Bengaluru" : "Pune",
    }));
    const m = marketInsights(jobs);
    expect(m.jobs).toBe(5);
    expect(m.topSkills[0]).toEqual({ skill: "Java", jobs: 3, share: 0.6 });
    expect(m.ctcLpa).toEqual({ p25: 9, median: 11, p75: 13, n: 5 });
    expect(m.stipendMonthly).toBeNull();
    expect(m.batches).toEqual([{ batch: 2025, jobs: 3 }, { batch: 2026, jobs: 2 }]);
    expect(m.cities[0]).toEqual({ city: "Bengaluru", jobs: 4 });
  });
  it("helpers", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5], 100)).toBe(5);
  });
});

describe("prep pack", () => {
  it("only uses what the JD states", () => {
    const p = prepPack({ ...base, mustHaveSkills: ["SQL", "Rust"], minCgpa: { value: 7, scale: 10 } }, { title: "Graduate Engineer", profileSkills: ["SQL"] });
    expect(p.map((x) => x.topic)).toEqual(["SQL", "Rust", "Fundamentals round", "Eligibility documents"]);
    expect(p[1]!.why).toMatch(/isn't in your profile/);
    expect(p[0]!.why).not.toMatch(/isn't in your profile/);
    expect(p[1]!.practice[0]).toMatch(/Rust/);
  });
});
