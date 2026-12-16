import { describe, expect, it } from "vitest";
import type { Profile } from "@jobradar/shared";
import { buildResume, diffResume, draftAnswers, draftOutreach, factLock, factsFromProfile, lintText, resumeLines } from "../../src/index.js";

const profile: Profile = {
  fullName: "Asha Rao",
  education: { degree: "B.Tech", branch: "CSE", institution: "Test Institute", batch: 2026, cgpa: { value: 8.1, scale: 10 }, activeBacklogs: 0 },
  skills: [{ name: "React", evidence: "project" }, { name: "Node.js", evidence: "project" }, { name: "SQL", evidence: "claimed" }],
  projects: [
    { name: "Poem Book", description: "A static site of poems.", skills: ["HTML"], url: null },
    { name: "Campus Hub", description: "A React and Node.js app for club events.", skills: ["React", "Node.js"], url: null },
    { name: "Ledger", description: "Tracks hostel expenses in SQL.", skills: ["SQL"], url: null },
    { name: "Snake", description: "A game.", skills: ["C"], url: null },
  ],
  experienceMonths: 0,
  githubUsername: null,
  preferences: { roles: [], locations: [], modes: [], jobTypes: [], minStipendMonthly: null, minCtcLpa: null },
};
const job = { title: "Software Engineer", companyName: "Testco", structured: { mustHaveSkills: ["React", "SQL", "Kubernetes"], niceToHaveSkills: ["Docker"] } };
const lock = (text: string) => factLock(factsFromProfile(profile), text);

describe("lintText", () => {
  it.each([
    ["stock_word", "I am passionate about code."],
    ["not_x_but_y", "It's not just a job, it's a mission."],
    ["not_x_but_y", "I bring not only code but also care."],
    ["dash", "I write code — daily."],
    ["dash", "I write code – daily."],
    ["sales_word", "A world-class app."],
    ["chatbot_residue", "I hope this email finds you well."],
    ["exclamation", "Hire me!"],
  ])("flags %s: %s", (rule, text) => {
    const r = lintText(text);
    expect(r.ok).toBe(false);
    const issue = r.issues.find((i) => i.rule === rule)!;
    expect(issue).toBeTruthy();
    expect(text.slice(issue.index, issue.index + issue.match.length)).toBe(issue.match);
  });

  it.each(["I built a full-stack app in 2025.", "Worked from 2022-2026 on React.", "I have not used Kubernetes.", ""])("passes: %s", (t) => expect(lintText(t)).toEqual({ ok: true, issues: [] }));
});

describe("factLock never lets an invented number or name through", () => {
  it.each([
    "I improved latency by 73%.",
    "I served 5000 users.",
    "I graduated in 2024.",
    "My CGPA is 9.4.",
    "I interned at Google.",
    "I interned at IBM Google.",
    "I interned at (Google).",
    'I interned at "Google".',
    "I used SQL Google tooling.",
    "I interned at Amazon/Flipkart.",
    "I used Kubernetes in production.",
    "See https://github.com/someoneelse/x for more.",
    "I cut load time by 10%.",
    "I made it 8x faster.",
    "I led a team of twelve engineers.",
  ])("rejects: %s", (t) => expect(lock(t).ok, JSON.stringify(lock(t))).toBe(false));

  it.each(["I built Campus Hub with React and Node.js.", "I am a B.Tech CSE student from the 2026 batch with CGPA 8.1/10 at Test Institute.", "Hi,\n\nThanks,\nAsha"])("accepts: %s", (t) =>
    expect(lock(t).violations).toEqual([]),
  );
});

describe("factsFromProfile / buildResume / diffResume", () => {
  it("base resume passes its own fact-lock and lint", () => {
    const d = buildResume(profile);
    expect(d.target).toBeNull();
    expect(lock(resumeLines(d).join("\n")).violations).toEqual([]);
    expect(lintText(d.summary).issues).toEqual([]);
  });

  it("tailored resume puts owned required skills first, three projects by overlap, invents nothing", () => {
    const d = buildResume(profile, job);
    expect(d.skills.slice(0, 2).sort()).toEqual(["React", "SQL"]);
    expect(d.skills).not.toContain("Kubernetes");
    expect(d.skills).not.toContain("Docker");
    expect(d.projects).toHaveLength(3);
    expect(d.projects[0]!.name).toBe("Campus Hub");
    expect(d.projects.map((p) => p.name)).toContain("Ledger");
    expect(d.summary).not.toMatch(/Kubernetes|Testco/);
    expect(buildResume(profile, job)).toEqual(d);
  });

  it("copes with an empty profile", () => {
    const empty: Profile = { ...profile, fullName: null, education: { degree: null, branch: null, institution: null, batch: null, cgpa: null, activeBacklogs: null }, skills: [], projects: [] };
    expect(() => buildResume(empty, job)).not.toThrow();
    for (const kind of ["email", "linkedin", "referral"] as const) expect(draftOutreach(kind, empty, job).text).not.toMatch(/undefined|null/);
  });

  it("diff ops reconstruct both sides", () => {
    const a = buildResume(profile);
    const b = buildResume(profile, job);
    const d = diffResume(a, b);
    expect(d.filter((l) => l.op !== "add").map((l) => l.text)).toEqual(resumeLines(a));
    expect(d.filter((l) => l.op !== "del").map((l) => l.text)).toEqual(resumeLines(b));
    expect(diffResume(a, a).every((l) => l.op === "same")).toBe(true);
  });
});

describe("drafts", () => {
  const long = { ...job, title: "Associate Software Development Engineer in Test, Platform Infrastructure and Developer Experience (Fixed Term)", companyName: "The Extraordinarily Long Named Consolidated Engineering Services Company of Greater Bengaluru Private Limited" };

  it.each([job, long])("LinkedIn note stays within 300 chars ($title)", (j) => {
    const t = draftOutreach("linkedin", profile, j).text;
    expect(t.length).toBeLessThanOrEqual(300);
  });

  it.each(["email", "linkedin", "referral"] as const)("%s passes lint and fact-lock", (kind) => {
    const d = draftOutreach(kind, profile, job);
    const text = [d.subject ?? "", d.text].join("\n");
    expect(lintText(text).issues).toEqual([]);
    expect(factLock(factsFromProfile(profile, [job.title, job.companyName]), text).violations).toEqual([]);
  });

  it("answers: bank wins, unknown stays empty, output passes lint", () => {
    const a = draftAnswers(profile, [{ key: "notice_period", question: "Notice?", answer: "Immediate" }], job);
    expect(a.find((x) => x.key === "notice_period")).toMatchObject({ answer: "Immediate", source: "bank" });
    expect(a.find((x) => x.key === "expected_ctc")).toMatchObject({ answer: "", source: "empty" });
    for (const x of a) expect(lintText(x.answer).issues).toEqual([]);
    expect(a.find((x) => x.key === "why_company")!.answer).not.toContain("Kubernetes");
  });
});
