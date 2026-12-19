import { describe, expect, it } from "vitest";
import {
  applicationFlags,
  emptyJobStructured,
  evaluateEligibility,
  extractBacklogs,
  extractBatches,
  extractCgpa,
  extractExperience,
  extractJobRules,
  extractPay,
  findSkillsInText,
  isIndiaEligible,
  normalizeSkill,
  parseLocations,
  scoreJob,
  type JobStructured,
  type Profile,
} from "../src/index.js";

const profile = (over: Partial<Profile> = {}): Profile => ({
  fullName: "Test Student",
  education: { degree: "B.Tech", branch: "CSE", institution: "X", batch: 2026, cgpa: { value: 7.8, scale: 10 }, activeBacklogs: 0 },
  skills: [
    { name: "React", evidence: "project" },
    { name: "TypeScript", evidence: "claimed" },
    { name: "SQL", evidence: "github" },
  ],
  projects: [{ name: "Shop", description: "", skills: ["Node.js", "PostgreSQL"], url: null }],
  experienceMonths: 3,
  githubUsername: null,
  preferences: { roles: ["frontend"], locations: ["Bengaluru"], modes: [], jobTypes: [], minStipendMonthly: null, minCtcLpa: 6 },
  ...over,
});

const job = (over: Partial<JobStructured> = {}): JobStructured => ({ ...emptyJobStructured(), ...over });

describe("rule extraction", () => {
  it.each([
    ["Open to 2025 and 2026 batch graduates.", [2025, 2026]],
    ["Eligible: 2024-2026 passouts", [2024, 2025, 2026]],
    ["Candidates graduating in 2026 only", [2026]],
    ["Founded in 2019, we build payments.", null],
    ["Freshers welcome!", null],
  ])("batches: %s", (text, want) => expect(extractBatches(text)).toEqual(want));

  it.each([
    ["0-2 years of experience", { min: 0, max: 2 }],
    ["1 to 3 yrs", { min: 1, max: 3 }],
    ["3+ years experience in Java", { min: 3, max: null }],
    ["Minimum 2 years", { min: 2, max: null }],
    ["Freshers can apply", { min: 0, max: 0 }],
    ["Great culture", null],
  ])("experience: %s", (text, want) => expect(extractExperience(text)).toEqual(want));

  it.each([
    ["Minimum CGPA of 7.0", { value: 7, scale: 10 }],
    ["CGPA 7.5/10 and above", { value: 7.5, scale: 10 }],
    ["60% aggregate throughout academics", { value: 60, scale: 100 }],
    ["Grow 30% faster", null],
  ])("cgpa: %s", (text, want) => expect(extractCgpa(text)).toEqual(want));

  it.each([
    ["No active backlogs", 0],
    ["Maximum 1 active backlog allowed", 1],
    ["Backend role", null],
  ])("backlogs: %s", (text, want) => expect(extractBacklogs(text)).toBe(want));

  it("pay: LPA range and stipend", () => {
    expect(extractPay("CTC: 6-8 LPA")).toMatchObject({ ctcLpaMin: 6, ctcLpaMax: 8 });
    expect(extractPay("Stipend: ₹25,000 per month")).toMatchObject({ stipendMonthlyInr: 25000 });
    expect(extractPay("Stipend of 30k/month")).toMatchObject({ stipendMonthlyInr: 30000 });
  });

  it("skills: aliases and no false 'java' inside 'javascript'", () => {
    expect(findSkillsInText("Strong in ReactJS, Node and Postgres. JavaScript a must.")).toEqual(
      expect.arrayContaining(["React", "PostgreSQL", "JavaScript"]),
    );
    expect(findSkillsInText("JavaScript developer")).not.toContain("Java");
    expect(normalizeSkill("golang")).toBe("Go");
  });

  it("full JD: fresher intern in Bengaluru with ambiguity notes", () => {
    const s = extractJobRules({
      title: "Software Engineering Intern",
      locationText: "Bangalore, India",
      descriptionText: "Freshers welcome. Requirements: React, TypeScript, REST APIs. Nice to have: Docker.",
    });
    expect(s.level).toBe("intern");
    expect(s.jobType).toBe("internship");
    expect(s.locations[0]).toMatchObject({ city: "Bengaluru", country: "India" });
    expect(s.mustHaveSkills).toEqual(expect.arrayContaining(["React", "TypeScript"]));
    expect(s.niceToHaveSkills).toContain("Docker");
    expect(s.ambiguities.join(" ")).toMatch(/batch/);
  });

  it("senior titles are not fresher roles", () => {
    expect(extractJobRules({ title: "Senior Backend Engineer", descriptionText: "5+ years" }).level).toBe("not_fresher");
  });
});

describe("locations", () => {
  it("parses Indian cities and remote", () => {
    expect(parseLocations("Gurgaon / Remote")).toEqual([
      { city: "Delhi NCR", country: "India", remote: false },
      { city: null, country: null, remote: true },
    ]);
  });
  it("excludes remote jobs that need US work authorization", () => {
    expect(isIndiaEligible(parseLocations("Remote - US"), false)).toBe(false);
    expect(isIndiaEligible(parseLocations("Remote"), true)).toBe(false);
    expect(isIndiaEligible(parseLocations("Pune, India"), false)).toBe(true);
  });
  it("a bare Remote next to foreign offices means remote abroad", () => {
    expect(isIndiaEligible(parseLocations("San Francisco, United States / Remote"), false)).toBe(false);
    expect(isIndiaEligible(parseLocations("Tokyo, Japan / Remote"), false)).toBe(false);
    expect(isIndiaEligible(parseLocations("Remote"), false)).toBe(true);
    expect(isIndiaEligible(parseLocations("Bengaluru / Remote"), false)).toBe(true);
  });
  it("remote within another country is not open to India, however it is written", () => {
    for (const t of ["CO-Colombia-Remote / Remote", "Remote - Mexico", "Texas Remote", "Remote Poland / Remote Spain", "Remote, AMER", "Thailand, Remote / Remote - Thailand"])
      expect(isIndiaEligible(parseLocations(t), false), t).toBe(false);
  });
  it("remote with no place, or with India, is open to India", () => {
    for (const t of ["Remote", "Fully Remote", "Remote / Global", "Remote - Worldwide", "Work from home", "In-Office / Remote India", "Remote - India", "Bengaluru - BLR2 / Remote - India"])
      expect(isIndiaEligible(parseLocations(t), false), t).toBe(true);
  });
  it("Indian states and smaller cities count as India", () => {
    expect(isIndiaEligible(parseLocations("tamil nadu"), false)).toBe(true);
    expect(isIndiaEligible(parseLocations("Mangaluru"), false)).toBe(true);
  });
});

describe("eligibility", () => {
  const cases: [string, Partial<JobStructured>, Partial<Profile["education"]>, string][] = [
    ["batch matches", { batches: [2025, 2026] }, {}, "eligible"],
    ["batch mismatch", { batches: [2024] }, {}, "mismatch"],
    ["batch unknown on profile", { batches: [2026] }, { batch: null }, "needs_info"],
    ["cgpa ok same scale", { minCgpa: { value: 7, scale: 10 } }, {}, "eligible"],
    ["cgpa too low", { minCgpa: { value: 8, scale: 10 } }, {}, "mismatch"],
    ["cgpa vs percentage converts", { minCgpa: { value: 70, scale: 100 } }, {}, "eligible"],
    ["cgpa missing", { minCgpa: { value: 7, scale: 10 } }, { cgpa: null }, "needs_info"],
    ["backlog limit", { maxActiveBacklogs: 0 }, { activeBacklogs: 2 }, "mismatch"],
    ["branch alias", { branches: ["CSE", "IT"] }, { branch: "Computer Science" }, "eligible"],
    ["branch mismatch", { branches: ["ECE"] }, {}, "mismatch"],
    ["degree ok", { degrees: ["B.Tech/B.E."] }, {}, "eligible"],
    ["nothing stated", {}, {}, "eligible"],
  ];
  it.each(cases)("%s", (_n, j, e, want) => {
    const p = profile();
    p.education = { ...p.education, ...e };
    expect(evaluateEligibility(p, job(j)).overall).toBe(want);
  });

  it("foreign work authorization is a hard mismatch", () => {
    expect(evaluateEligibility(profile(), job({ requiresForeignWorkAuth: true })).overall).toBe("mismatch");
  });

  it("explains the exact reason", () => {
    const r = evaluateEligibility(profile(), job({ batches: [2024] }));
    expect(r.checks[0]?.detail).toBe("Requires 2024 batch; yours is 2026.");
  });
});

describe("scoring", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const base = {
    title: "Frontend Developer",
    firstSeenAt: new Date("2026-12-16T02:00:00Z"),
    structured: job({
      level: "new_grad",
      jobType: "full_time",
      mustHaveSkills: ["React", "TypeScript"],
      locations: [{ city: "Bengaluru", country: "India", remote: false }],
      pay: { stipendMonthlyInr: null, ctcLpaMin: 6, ctcLpaMax: 9 },
    }),
  };

  it("strong match with explained reasons", () => {
    const r = scoreJob(profile(), base, now);
    expect(r.bucket).toBe("strong");
    expect(r.score).toBeGreaterThanOrEqual(60);
    expect(r.reasons[0]).toMatch(/React/);
  });

  it("missing a must-have makes it a stretch", () => {
    const r = scoreJob(profile(), { ...base, structured: { ...base.structured, mustHaveSkills: ["React", "Kubernetes"] } }, now);
    expect(r.missingMustHave).toEqual(["Kubernetes"]);
    expect(r.bucket).not.toBe("strong");
  });

  it("evidence matters: GitHub-verified beats claimed", () => {
    const claimed = scoreJob(profile({ skills: [{ name: "React", evidence: "claimed" }], projects: [] }), base, now).score;
    const github = scoreJob(profile({ skills: [{ name: "React", evidence: "github" }], projects: [] }), base, now).score;
    expect(github).toBeGreaterThan(claimed);
  });

  it("senior roles are always weak", () => {
    expect(scoreJob(profile(), { ...base, structured: { ...base.structured, level: "not_fresher" } }, now).bucket).toBe("weak");
  });
});

describe("application flags", () => {
  const now = new Date("2026-12-16T00:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 864e5);

  it("flags likely ghosted after 21 quiet days", () => {
    const r = applicationFlags({ status: "applied", appliedAt: daysAgo(25), lastSignalAt: null, jobClosedAt: null }, now);
    expect(r.flags).toEqual(["likely_ghosted"]);
  });
  it("does not flag within the window", () => {
    expect(applicationFlags({ status: "applied", appliedAt: daysAgo(5), lastSignalAt: null, jobClosedAt: null }, now).flags).toEqual([]);
  });
  it("flags posting closed after applying", () => {
    const r = applicationFlags({ status: "applied", appliedAt: daysAgo(5), lastSignalAt: null, jobClosedAt: daysAgo(1) }, now);
    expect(r.flags).toEqual(["posting_closed"]);
  });
  it("never flags finished applications", () => {
    expect(applicationFlags({ status: "rejected", appliedAt: daysAgo(90), lastSignalAt: null, jobClosedAt: daysAgo(1) }, now).flags).toEqual([]);
  });
});

import { isTechRole, mergeStructured } from "../src/index.js";

describe("classification and merge", () => {
  it.each([
    ["Software Engineer, New Grad", null, true],
    ["SDE Intern", null, true],
    ["Data Analyst", null, true],
    ["Account Executive - Enterprise", null, false],
    ["Team Leader-LRM- Chennai", null, false],
    ["Associate", "Engineering", true],
    ["Field Facilitator - 6 months", null, false],
  ])("isTechRole(%s)", (title, dept, want) => expect(isTechRole(title, dept)).toBe(want));

  it("rules win on exact numbers, AI fills gaps", () => {
    const rules = { ...emptyJobStructured(), batches: [2026], mustHaveSkills: ["React"] };
    const merged = mergeStructured(rules, {
      level: "new_grad", batches: [2025], experienceMin: 0, experienceMax: 1, degrees: ["B.Tech"], branches: null,
      minCgpa: 7, minCgpaScale: 10, maxActiveBacklogs: 0, mustHaveSkills: ["reactjs", "Node"], niceToHaveSkills: ["React", "Docker"],
      stipendMonthlyInr: null, ctcLpaMin: 6, ctcLpaMax: 8, requiresForeignWorkAuth: false, deadline: null, ambiguities: ["x"],
    });
    expect(merged.batches).toEqual([2026]);
    expect(merged.level).toBe("new_grad");
    expect(merged.minCgpa).toEqual({ value: 7, scale: 10 });
    expect(merged.mustHaveSkills).toEqual(["React", "Node.js"]);
    expect(merged.niceToHaveSkills).toEqual(["Docker"]);
    expect(merged.pay.ctcLpaMax).toBe(8);
  });
});

import { classifyLevel, prettyCompanyName } from "../src/index.js";

describe("level and company names", () => {
  it.each([
    ["Software Development Engineer 2, Model API Platform", null, "not_fresher"],
    ["Technical Support Engineer 2", { min: 0, max: 1 }, "junior"],
    ["SDE I", null, "new_grad"],
    ["Associate Software Engineer", { min: 4, max: 6 }, "not_fresher"],
    ["Software Engineer (UI) - Winter Intern", null, "intern"],
    ["Software Engineer", { min: 1, max: 2 }, "junior"],
  ] as const)("classifyLevel(%s)", (title, exp, want) => expect(classifyLevel(title, "", exp ? { ...exp } : null)).toBe(want));

  it.each([
    ["Rubrik Job Board", "Rubrik"],
    ["hevodata", "Hevo Data"],
    ["zeta", "Zeta"],
    ["OpenAI", "OpenAI"],
    ["openai", "OpenAI"],
    ["Careers at KKR", "KKR"],
  ])("prettyCompanyName(%s)", (raw, want) => expect(prettyCompanyName(raw)).toBe(want));

  it("drops non-tech specialist roles", () => {
    expect(isTechRole("Billing Support Specialist", "Technical Support")).toBe(false);
    expect(isTechRole("Audiobook Specialists (Freelance)", null)).toBe(false);
    expect(isTechRole("Security Engineer", null)).toBe(true);
  });
});

describe("bucket calibration on long skill lists", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const p: Profile = {
    fullName: null,
    education: { degree: "B.Tech", branch: "CSE", institution: null, batch: 2026, cgpa: { value: 8, scale: 10 }, activeBacklogs: 0 },
    skills: ["React", "Node.js", "TypeScript", "PostgreSQL", "Docker"].map((name) => ({ name, evidence: "claimed" as const })),
    projects: [],
    experienceMonths: 0,
    githubUsername: null,
    preferences: { roles: [], locations: [], modes: [], jobTypes: [], minStipendMonthly: null, minCtcLpa: null },
  };
  const jobWith = (mustHaveSkills: string[]) => ({
    title: "Software Engineer",
    firstSeenAt: now,
    structured: { ...emptyJobStructured(), level: "new_grad" as const, jobType: "full_time" as const, mustHaveSkills },
  });
  it("4 of 5 required skills is strong", () => expect(scoreJob(p, jobWith(["React", "Node.js", "TypeScript", "PostgreSQL", "Kubernetes"]), now).bucket).toBe("strong"));
  it("2 of 5 is a stretch", () => expect(scoreJob(p, jobWith(["React", "Node.js", "Go", "Kubernetes", "Kafka"]), now).bucket).toBe("stretch"));
  it("0 of 4 is weak", () => expect(scoreJob(p, jobWith(["Go", "Kubernetes", "Kafka", "Rust"]), now).bucket).toBe("weak"));
});

import { extractBranches, extractDegrees } from "../src/index.js";

describe("degree and branch rules come only from education sentences", () => {
  const gitlab = "GitLab is the platform for DevSecOps. It helps teams ship. What you'll do: be a QA engineer and make it reliable.";
  it("ignores the English words 'it' and 'be'", () => {
    expect(extractDegrees(gitlab)).toBeNull();
    expect(extractBranches(gitlab)).toBeNull();
  });
  it("reads Indian campus eligibility lines", () => {
    const jd = "Eligibility: B.Tech/BE in CSE, IT or ECE (2026 batch) with 7 CGPA.";
    expect(extractDegrees(jd)).toEqual(["B.Tech/B.E."]);
    expect(extractBranches(jd)).toEqual(["CSE", "IT", "ECE"]);
  });
  it("treats 'or related field' as no hard branch rule", () => {
    const jd = "Bachelor's degree in Computer Science or a related field.";
    expect(extractBranches(jd)).toBeNull();
  });
  it("finds BCA/MCA only in capitals", () => {
    expect(extractDegrees("Qualification: BCA or MCA graduates.")).toEqual(["MCA", "BCA"]);
  });
});

describe("B.E. is not the verb 'be'", () => {
  it.each([
    ["As a DevRel Engineer, you'll be a bridge. YOU MIGHT BE A GOOD FIT IF you ship.", null],
    ["Degree: BE/B.Tech in any branch.", ["B.Tech/B.E."]],
    ["Must hold a B.E. or B.Tech degree in CSE.", ["B.Tech/B.E."]],
    ["Graduates with a bachelor's degree will be considered.", null],
  ] as const)("%s", (text, want) => expect(extractDegrees(text)).toEqual(want));
});
