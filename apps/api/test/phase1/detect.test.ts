import { describe, expect, it } from "vitest";
import { detectBoardsInHtml, detectFromUrl, findCareerLinks } from "@jobradar/ats";

describe("Workable / SmartRecruiters detection", () => {
  it.each([
    ["https://apply.workable.com/acme/j/ABC123/", "workable", "acme", "ABC123"],
    ["https://acme.workable.com/", "workable", "acme", null],
    ["https://jobs.smartrecruiters.com/Acme/743999000-engineer", "smartrecruiters", "Acme", "743999000"],
  ])("%s", (url, ats, token, postingId) => {
    expect(detectFromUrl(url)).toMatchObject({ board: { ats, token }, postingId });
  });

  it("ignores lookalike hosts", () => {
    expect(detectFromUrl("https://apply.workable.com.evil.example/acme").board).toBeNull();
  });

  it("finds embedded boards", () => {
    const refs = detectBoardsInHtml(`<a href="https://apply.workable.com/acme/">x</a><a href="https://careers.smartrecruiters.com/Globex">y</a>`);
    expect(refs).toEqual(expect.arrayContaining([{ ats: "workable", token: "acme" }, { ats: "smartrecruiters", token: "Globex" }]));
  });
});

describe("findCareerLinks stays on the same site", () => {
  const link = (href: string) => `<a href="${href}">Careers</a>`;
  it("follows own subdomains", () => {
    expect(findCareerLinks(link("https://careers.acme.com/jobs"), "https://www.acme.com/")).toEqual(["https://careers.acme.com/jobs"]);
  });
  it.each([
    ["https://other.example/careers", "https://acme.com/"],
    ["https://evilacme.com/careers", "https://acme.com/"],
    ["https://unrelated.co.in/careers", "https://acme.co.in/"],
  ])("does not follow %s from %s", (href, base) => {
    expect(findCareerLinks(link(href), base)).toEqual([]);
  });
});
