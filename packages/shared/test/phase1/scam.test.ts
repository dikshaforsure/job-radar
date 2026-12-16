import { describe, expect, it } from "vitest";
import * as shared from "../../src/index.js";

const check = (shared as any).checkScam;
const run = (text: string, url = "https://boards.greenhouse.io/testco/jobs/1", companyName = "Testco") => check({ text, url, companyName });
const clean = "Testco is hiring Software Engineers from the 2026 batch. React and SQL. CTC 8 LPA. Apply on our careers site.";

describe.skipIf(!check)("checkScam", () => {
  it("passes a clean posting", () => {
    const r = run(clean);
    expect(r.level).toBe("ok");
    expect(r.score).toBeLessThan(30);
    expect(r.score).toBeGreaterThanOrEqual(0);
  });

  it.each([
    "Pay a registration fee of Rs 500 to confirm your slot.",
    "A training fee of INR 2,000 is required before joining.",
    "Candidates must submit a security deposit of ₹5000.",
    "Refundable deposit of Rs. 1500 for the laptop.",
    "You need to pay a laptop charge before onboarding.",
    "Deposit ₹999 (100% refundable) to receive the offer letter.",
  ])("blocks fee request: %s", (s) => {
    const r = run(`${clean} ${s}`);
    expect(r.level).toBe("block");
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.score).toBeLessThanOrEqual(100);
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  // False positives: a JD that says there is NO fee, or that uses these words in a product sense.
  it.each([
    "We never charge any registration fee. Beware of fraudsters.",
    "There is no application fee.",
    "You will build our security training platform and deposit flows for a fintech product.",
  ])("does not block: %s", (s) => {
    expect(run(`${clean} ${s}`).level).not.toBe("block");
  });

  it.each([
    ["shortened link", "Apply here: https://bit.ly/3abcXyz"],
    ["free-mail recruiter", "Send your resume to our HR at testco.hr.team@gmail.com"],
    ["course sale", "Enroll in our paid certification course to get placed."],
    ["whatsapp-only contact", "No emails. Contact only on WhatsApp 9876543210 to apply."],
    ["daily earnings", "Freshers earn Rs 3000 per day from simple typing."],
    ["work from home earn", "Work from home and earn money in your spare time."],
    ["fresher pay above 25 LPA", "Freshers: CTC 40 LPA, no interview needed."],
  ])("cautions on %s", (_n, s) => {
    const r = run(`${clean} ${s}`);
    expect(["caution", "block"]).toContain(r.level);
    expect(r.score).toBeGreaterThanOrEqual(30);
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  it("cautions when the apply domain is neither an ATS nor the company", () => {
    expect(run(clean, "https://totally-unrelated-site.xyz/apply").level).toBe("caution");
  });

  it.each(["https://testco.com/careers/1", "https://careers.testco.in/1", "https://jobs.lever.co/testco/x", "https://jobs.ashbyhq.com/testco/x", "https://apply.workable.com/testco/j/ABC/", "https://jobs.smartrecruiters.com/Testco/1"])(
    "accepts company or ATS domain %s",
    (url) => expect(run(clean, url).level).toBe("ok"),
  );

  it("copes with empty text and a bad url", () => {
    expect(() => run("", "not a url", "")).not.toThrow();
  });
});
