import { describe, expect, it } from "vitest";
import type { Profile } from "@jobradar/shared";
import { buildResume, diffResume, draftAnswers, draftOutreach, factLock, factsFromProfile, lintText, resumeLines, LINKEDIN_NOTE_MAX } from "../src/index.js";

const profile: Profile = {
  fullName: "Asha Verma",
  education: { degree: "B.Tech", branch: "Computer Science", institution: "NIT Trichy", batch: 2026, cgpa: { value: 8.4, scale: 10 }, activeBacklogs: 0 },
  skills: [
    { name: "React", evidence: "project" },
    { name: "Node.js", evidence: "project" },
    { name: "PostgreSQL", evidence: "claimed" },
    { name: "Python", evidence: "claimed" },
  ],
  projects: [
    { name: "Campus Hub", description: "A club events app used by 1200 students. Real-time RSVPs with WebSockets.", skills: ["React", "Node.js"], url: "https://github.com/asha/campus-hub" },
    { name: "Mess Menu Bot", description: "Telegram bot that posts the daily menu.", skills: ["Python"], url: null },
  ],
  experienceMonths: 0,
  githubUsername: "asha",
  preferences: { roles: [], locations: [], modes: [], jobTypes: [], minStipendMonthly: null, minCtcLpa: null },
  contact: { email: "asha@example.test", phone: "+91 90000 00000", linkedinUrl: null, portfolioUrl: null, city: "Bengaluru" },
};
const job = { title: "Software Engineer", companyName: "Acme", structured: { mustHaveSkills: ["React", "SQL"], niceToHaveSkills: ["Docker"] } };
const facts = factsFromProfile(profile, [job.title, job.companyName]);

describe("lintText", () => {
  it.each([
    ["stock_word", "I leveraged a robust stack to delve into data."],
    ["not_x_but_y", "This is not just a job, but a calling."],
    ["dash", "I built it — fast."],
    ["sales_word", "A world-class engineer."],
    ["chatbot_residue", "I hope this email finds you well."],
    ["exclamation", "Thanks!"],
  ])("flags %s", (rule, text) => {
    const r = lintText(text);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.rule)).toContain(rule);
  });
  it("passes plain writing and date ranges", () => {
    expect(lintText("I built Campus Hub with React and Node.js between 2022-2026.").ok).toBe(true);
  });
});

describe("factLock", () => {
  it("rejects invented numbers, names and skills", () => {
    const r = factLock(facts, "Improved load time by 95% at Google using Kubernetes.");
    expect(r.ok).toBe(false);
    expect(r.violations.map((v) => v.kind).sort()).toEqual(["name", "number", "skill"]);
  });
  it("accepts facts from the profile", () => {
    expect(factLock(facts, "Built Campus Hub, used by 1200 students, with React and Node.js at NIT Trichy.").ok).toBe(true);
  });
});

describe("buildResume", () => {
  const base = buildResume(profile);
  const tailored = buildResume(profile, job);
  it("puts the job's skills first and stays fact-locked and lint-clean", () => {
    expect(tailored.skills[0]).toBe("React");
    expect(tailored.highlighted).toEqual(["React"]);
    for (const line of resumeLines(tailored)) {
      expect(factLock(facts, line).violations, line).toEqual([]);
      expect(lintText(line).issues, line).toEqual([]);
    }
  });
  it("diffs base and tailored", () => {
    const d = diffResume(base, tailored);
    expect(d.some((l) => l.op !== "same")).toBe(true);
    expect(d.filter((l) => l.op !== "del").map((l) => l.text)).toEqual(resumeLines(tailored));
  });
});

describe("drafts", () => {
  it("answers come from the bank, the profile, or are marked empty", () => {
    const a = draftAnswers(profile, [{ key: "notice_period", question: "Notice period?", answer: "Immediate" }], job);
    expect(a.find((x) => x.key === "notice_period")).toMatchObject({ source: "bank", answer: "Immediate" });
    expect(a.find((x) => x.key === "github")).toMatchObject({ source: "profile", answer: "https://github.com/asha" });
    expect(a.find((x) => x.key === "expected_ctc")).toMatchObject({ source: "empty", answer: "" });
    const why = a.find((x) => x.key === "why_company")!;
    expect(why.source).toBe("draft");
    expect(lintText(why.answer).ok).toBe(true);
    expect(factLock(facts, why.answer).violations).toEqual([]);
  });
  it.each(["email", "linkedin", "referral"] as const)("%s outreach is lint-clean and fact-locked", (kind) => {
    const d = draftOutreach(kind, profile, job, { appliedOn: "12 December" });
    expect(lintText(d.text).issues).toEqual([]);
    expect(factLock(factsFromProfile(profile, [job.title, job.companyName, "12 December"]), d.text).violations).toEqual([]);
    if (kind === "linkedin") expect(d.text.length).toBeLessThanOrEqual(LINKEDIN_NOTE_MAX);
  });
  it("linkedin note fits 300 chars even with long names", () => {
    const long = { ...job, title: "Senior Associate Software Development Engineer in Test, Platform Reliability and Developer Productivity", companyName: "Very Long Company Name Technologies Private Limited" };
    expect(draftOutreach("linkedin", profile, long).text.length).toBeLessThanOrEqual(LINKEDIN_NOTE_MAX);
  });
});
