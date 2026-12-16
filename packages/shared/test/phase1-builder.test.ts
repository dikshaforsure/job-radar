import { describe, expect, it } from "vitest";
import { affinityBoost, checkScam, classifyEmail, learnAffinity, matchEmailToApplication, statusFromEmail } from "../src/index.js";

const now = new Date("2026-12-17T00:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 864e5);

describe("checkScam", () => {
  it("blocks fee requests", () => {
    const r = checkScam({ text: "Selected! Pay a registration fee of Rs 1500 to confirm your seat." });
    expect(r.level).toBe("block");
  });
  it("passes an ordinary official post", () => {
    expect(checkScam({ text: "Acme is hiring SDE-1 (2025 batch). Apply on our careers page.", url: "https://boards.greenhouse.io/acme/jobs/1", companyName: "Acme" }).level).toBe("ok");
  });
  it("cautions on shorteners, free-mail HR and domain mismatch", () => {
    expect(checkScam({ text: "Send resume to hr.acme@gmail.com", companyName: "Acme" }).level).toBe("caution");
    expect(checkScam({ text: "Apply: https://bit.ly/abc" }).level).toBe("caution");
    const r = checkScam({ text: "Apply now", url: "https://jobs-portal-hiring.xyz/apply", companyName: "Infosys" });
    expect(r.reasons.join(" ")).toMatch(/doesn't match/);
  });
  it("flags too-good fresher pay", () => {
    expect(checkScam({ text: "Freshers wanted, 40 LPA, no interview" }).score).toBeGreaterThanOrEqual(30);
  });
});

describe("learnAffinity", () => {
  const job = { companyName: "Acme", title: "Frontend Engineer", skills: ["React", "TypeScript"] };
  it("decays with a 30-day half-life", () => {
    const fresh = learnAffinity([{ type: "save", at: daysAgo(0), job }], now);
    const old = learnAffinity([{ type: "save", at: daysAgo(30), job }], now);
    expect(old.companies.acme! / fresh.companies.acme!).toBeCloseTo(0.5, 5);
  });
  it("company dismissals only hit the company", () => {
    const a = learnAffinity([{ type: "dismiss", reason: "company", at: now, job }], now);
    expect(a.companies.acme).toBeLessThan(0);
    expect(Object.keys(a.skills)).toHaveLength(0);
  });
  it("location dismissals teach nothing", () => {
    const a = learnAffinity([{ type: "dismiss", reason: "location", at: now, job }], now);
    expect(a).toEqual({ skills: {}, companies: {}, roles: {} });
  });
  it("boost is capped and explained", () => {
    const a = learnAffinity(Array.from({ length: 20 }, () => ({ type: "apply" as const, at: now, job })), now);
    const b = affinityBoost(a, job);
    expect(b.points).toBe(10);
    expect(b.reason).toMatch(/Because you/);
    expect(affinityBoost(learnAffinity([], now), job)).toEqual({ points: 0, reason: null });
  });
});

describe("email tracking", () => {
  it("classifies a rejection that also thanks you", () => {
    const c = classifyEmail({ from: "no-reply@greenhouse.io", subject: "Your application to Acme", text: "Thank you for applying. Unfortunately, we have decided to move forward with other candidates." });
    expect(c.kind).toBe("rejection");
    expect(c.confidence).toBeGreaterThan(0.9);
    expect(c.evidence).toMatch(/Unfortunately/);
  });
  it("classifies assessment, interview, confirmation, other", () => {
    expect(classifyEmail({ from: "a@hackerrank.com", subject: "Coding test", text: "Please complete the assessment." }).kind).toBe("assessment");
    expect(classifyEmail({ from: "hr@acme.com", subject: "Interview invitation", text: "We'd like to schedule an interview." }).kind).toBe("interview");
    expect(classifyEmail({ from: "hr@acme.com", subject: "Received", text: "We have received your application." }).kind).toBe("confirmation");
    expect(classifyEmail({ from: "news@acme.com", subject: "Newsletter", text: "Our product update." }).kind).toBe("other");
  });
  it("matches to the right application and refuses ties", () => {
    const apps = [
      { id: "a", companyName: "Acme Technologies", title: "Frontend Engineer" },
      { id: "b", companyName: "Globex", title: "Backend Engineer" },
    ];
    expect(matchEmailToApplication({ from: "Acme Hiring <jobs@acme.com>", subject: "Frontend Engineer application", text: "" }, apps)?.applicationId).toBe("a");
    expect(matchEmailToApplication({ from: "x@unknown.com", subject: "Hello", text: "" }, apps)).toBeNull();
    const twins = [
      { id: "a", companyName: "Acme", title: "SDE" },
      { id: "b", companyName: "Acme", title: "SDE" },
    ];
    expect(matchEmailToApplication({ from: "jobs@acme.com", subject: "SDE", text: "" }, twins)).toBeNull();
  });
  it("never moves a card backwards", () => {
    expect(statusFromEmail("rejection", "interview")).toBe("rejected");
    expect(statusFromEmail("confirmation", "interview")).toBeNull();
    expect(statusFromEmail("interview", "offer")).toBeNull();
    expect(statusFromEmail("assessment", "applied")).toBe("interview");
    expect(statusFromEmail("confirmation", "saved")).toBe("applied");
  });
});
