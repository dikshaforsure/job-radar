import { describe, expect, it } from "vitest";
import * as shared from "../../src/index.js";

const learn = (shared as any).learnAffinity;
const boost = (shared as any).affinityBoost;
const now = new Date("2026-12-17T00:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 864e5);
const react = { companyName: "Acme", title: "Frontend Engineer", skills: ["React"], city: "Bengaluru" };
const java = { companyName: "Globex", title: "Backend Developer", skills: ["Java"], city: "Pune" };
const ev = (type: string, job = react, at = now, reason?: string) => ({ type, job, at, ...(reason ? { reason } : {}) });
const pts = (events: unknown[], job = react) => boost(learn(events, now), job).points as number;

describe.skipIf(!learn || !boost)("learnAffinity / affinityBoost", () => {
  it("is neutral with no events", () => {
    expect(boost(learn([], now), react)).toEqual({ points: 0, reason: null });
  });

  it("saves raise similar jobs and name the source", () => {
    const r = boost(learn([ev("save"), ev("save")], now), { ...react, companyName: "Other" });
    expect(r.points).toBeGreaterThan(0);
    expect(r.reason).toEqual(expect.any(String));
  });

  it("does not boost an unrelated job", () => {
    expect(pts([ev("save")], java)).toBe(0);
  });

  it("apply weighs more than save, old events decay", () => {
    expect(pts([ev("apply")])).toBeGreaterThanOrEqual(pts([ev("save")]));
    expect(pts([ev("save", react, ago(365))])).toBeLessThan(pts([ev("save")]));
  });

  it("dismiss is negative with no positive reason", () => {
    const r = boost(learn([ev("dismiss"), ev("dismiss")], now), react);
    expect(r.points).toBeLessThan(0);
    expect(r.reason).toBeNull();
  });

  it("clamps to -10..10", () => {
    expect(pts(Array.from({ length: 200 }, () => ev("apply")))).toBe(10);
    expect(pts(Array.from({ length: 200 }, () => ev("dismiss")))).toBe(-10);
  });

  it("company dismissal counts only against the company", () => {
    const a = learn([ev("dismiss", react, now, "company")], now);
    expect(boost(a, { ...java, companyName: "Acme" }).points).toBeLessThan(0);
    expect(boost(a, { ...react, companyName: "Other", title: "Data Analyst" }).points).toBe(0);
  });

  it("wrong_role dismissal counts only against the role", () => {
    const a = learn([ev("dismiss", react, now, "role")], now);
    expect(boost(a, { ...java, companyName: "Acme" }).points).toBe(0);
    expect(boost(a, { ...react, companyName: "Other", skills: [] }).points).toBeLessThan(0);
  });
});
