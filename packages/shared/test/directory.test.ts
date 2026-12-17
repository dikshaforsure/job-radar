import { describe, expect, it } from "vitest";
import { atsHint, blockedSite, boardTokenGuesses, cleanText, directoryCities, directoryRoles, employerType, pollMinutesFor } from "../src/directory.js";

describe("blockedSite", () => {
  it("blocks job boards and their subdomains, not lookalikes or company sites", () => {
    expect(blockedSite("https://www.linkedin.com/company/pronto-india/")?.site).toBe("LinkedIn");
    expect(blockedSite("https://in.linkedin.com/jobs/view/1")?.site).toBe("LinkedIn");
    expect(blockedSite("https://www.naukri.com/job-listings-x")?.site).toBe("Naukri");
    expect(blockedSite("https://in.indeed.com/viewjob?jk=1")?.site).toBe("Indeed");
    expect(blockedSite("https://chat.whatsapp.com/abc")?.site).toBe("WhatsApp");
    expect(blockedSite("https://www.ycombinator.com/companies/lab0")?.site).toBe("Y Combinator's directory");
    expect(blockedSite("https://notlinkedin.com/careers")).toBeNull();
    expect(blockedSite("https://www.instahyre.com/careers/")).toBeNull();
    expect(blockedSite("https://boards.greenhouse.io/acme")).toBeNull();
    expect(blockedSite("not a url")).toBeNull();
    // A job board's own careers page is a company page; LinkedIn's never is.
    expect(blockedSite("https://internshala.com/careers")).toBeNull();
    expect(blockedSite("https://internshala.com/internships/python")?.site).toBe("Internshala");
    expect(blockedSite("https://careers.linkedin.com/")?.site).toBe("LinkedIn");
  });
});

describe("employerType", () => {
  it.each([
    ["IT Services & Consulting", "it_services"],
    ["India GCC / MNC", "gcc_mnc"],
    ["Global Tech / Product", "big_tech"],
    ["Public Indian Enterprise", "public_enterprise"],
    ["NSE/BSE Listed FinTech SaaS", "public_enterprise"],
    ["Unicorn (Insight/B Capital)", "unicorn"],
    ["Series E ($100M)", "unicorn"],
    ["Funded Startup / Unicorn", "unicorn"],
    ["Series C ($40M, Tiger/Z47)", "growth_startup"],
    ["Profitable Scaleup", "growth_startup"],
    ["YC W17 / Series B ($20M)", "early_startup"],
    ["Seed", "early_startup"],
    ["Philanthropic AI Institute", "other"],
    [null, "other"],
  ])("%s → %s", (c, t) => expect(employerType(c)).toBe(t));
});

describe("directory fields", () => {
  it("finds canonical cities and flags pan-India, remote and global", () => {
    expect(directoryCities(["Bengaluru", "Gurugram", "Pune"])).toEqual({ cities: ["Bengaluru", "Delhi NCR", "Pune"], panIndia: false, remote: false, global: false });
    expect(directoryCities(["Pan-India (15+ Cities)"]).panIndia).toBe(true);
    expect(directoryCities(["Remote / Global"])).toMatchObject({ remote: true, global: true, cities: [] });
  });

  it("maps role hints onto the app's role keys", () => {
    expect(directoryRoles(["SWE (Java/React)", "Data", "AI/ML", "QA", "Cyber/GRC", "Firmware"])).toEqual(["backend", "data", "embedded", "frontend", "machine learning", "qa", "security", "software"]);
  });

  it("polls big hirers more often", () => {
    expect(pollMinutesFor(9872)).toBe(30);
    expect(pollMinutesFor(345)).toBe(60);
    expect(pollMinutesFor(125)).toBe(120);
    expect(pollMinutesFor(54)).toBe(240);
    expect(pollMinutesFor(6)).toBe(360);
    expect(pollMinutesFor(null)).toBe(180);
  });

  it("cleans the sheet's broken dashes, reads ATS hints, guesses board tokens", () => {
    expect(cleanText("Tier 2: High Volume (300�999)")).toBe("Tier 2: High Volume (300–999)");
    expect(cleanText("  ")).toBeNull();
    expect(atsHint("Direct Portal (Greenhouse)")).toBe("greenhouse");
    expect(atsHint("Direct Portal")).toBeNull();
    expect(boardTokenGuesses("Hugging Face", "apply.workable.com")).toEqual(["huggingface", "hugging-face", "apply"]);
    expect(boardTokenGuesses("Yubi (CredAvenue)", "www.go-yubi.com")).toEqual(["yubi", "go-yubi"]);
    expect(boardTokenGuesses("Razorpay Software Pvt Ltd")).toEqual(["razorpay"]);
  });
});

describe("directoryBoost", () => {
  it("is small, named when positive, and zero without data", async () => {
    const { directoryBoost } = await import("../src/directory.js");
    expect(directoryBoost({ hiresFreshers: true })).toEqual({ points: 3, reason: "Hires freshers regularly" });
    expect(directoryBoost({ hiresFreshers: false }).points).toBe(-3);
    expect(directoryBoost(null)).toEqual({ points: 0, reason: null });
  });
});

describe("directoryMatch", () => {
  const base = { roles: ["backend", "software"], cities: ["Bengaluru"], panIndia: false, remote: false, hiresFreshers: true, jobVolume: 100 };
  const prefs = { roles: ["Backend Developer"], locations: ["Bangalore"], remoteOk: false, experienceMonths: 0 };
  it("scores role, city and fresher fit with reasons", async () => {
    const { directoryMatch } = await import("../src/directory.js");
    const m = directoryMatch(base, prefs);
    expect(m.reasons).toEqual(["Hires for backend", "In Bengaluru", "Hires freshers"]);
    expect(m.score).toBe(5 + 3 + 2 + 2);
  });
  it("drops companies with no role or place in common, accepts pan-India and remote", async () => {
    const { directoryMatch } = await import("../src/directory.js");
    expect(directoryMatch({ ...base, roles: ["qa"] }, prefs).score).toBe(0);
    expect(directoryMatch({ ...base, cities: ["Pune"] }, prefs).score).toBe(0);
    expect(directoryMatch({ ...base, cities: [], panIndia: true }, prefs).reasons).toContain("Hires across India");
    expect(directoryMatch({ ...base, cities: [], remote: true }, { ...prefs, remoteOk: true }).reasons).toContain("Remote-friendly");
    expect(directoryMatch(base, { ...prefs, roles: [], locations: [] }).score).toBeGreaterThan(0);
  });
});
