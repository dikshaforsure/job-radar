import { describe, expect, it } from "vitest";
import * as shared from "../../src/index.js";

const classify = (shared as any).classifyEmail;
const match = (shared as any).matchEmailToApplication;
const next = (shared as any).statusFromEmail;
const mail = (text: string, subject = "Your application", from = "careers@testco.com") => ({ from, subject, text });

describe.skipIf(!classify)("classifyEmail", () => {
  it.each([
    ["confirmation", "Thank you for applying to Testco. We have received your application."],
    ["rejection", "Unfortunately, we have decided not to move forward with your application."],
    ["rejection", "Thank you for interviewing. We regret to inform you that you were not selected."],
    ["interview", "We would like to schedule an interview with you next week."],
    ["assessment", "Please complete the online assessment on HackerRank within 3 days."],
    ["offer", "We are pleased to offer you the position of Software Engineer."],
    ["other", "Our monthly newsletter is here. Read about our new office."],
  ])("classifies %s", (kind, text) => {
    const r = classify(mail(text));
    expect(r.kind).toBe(kind);
    expect(r.confidence).toBeGreaterThanOrEqual(0);
    expect(r.confidence).toBeLessThanOrEqual(1);
  });

  it("quotes the matching sentence as evidence", () => {
    const r = classify(mail("Hi Asha. Unfortunately, we will not be moving forward. Best wishes."));
    expect(r.evidence).toContain("not be moving forward");
  });

  it("known ATS sender raises confidence", () => {
    const text = "Thank you for applying. We have received your application.";
    expect(classify(mail(text, "Application received", "no-reply@greenhouse.io")).confidence).toBeGreaterThan(
      classify(mail(text, "Application received", "someone@random.example")).confidence,
    );
  });

  it("handles empty input", () => {
    expect(classify({ from: "", subject: "", text: "" }).kind).toBe("other");
  });
});

const apps = [
  { id: "a1", companyName: "Testco", title: "Software Engineer" },
  { id: "a2", companyName: "Globex", title: "Data Analyst" },
];

describe.skipIf(!match)("matchEmailToApplication", () => {
  it.each([
    ["sender domain", { from: "hr@testco.com", subject: "Update", text: "Hello" }],
    ["display name", { from: "Testco Recruiting <no-reply@greenhouse.io>", subject: "Update", text: "Hello" }],
    ["subject", { from: "no-reply@greenhouse.io", subject: "Your Testco application", text: "Hello" }],
    ["body", { from: "no-reply@greenhouse.io", subject: "Update", text: "Thanks for applying to Testco." }],
  ])("matches by %s", (_n, email) => {
    expect(match(email, apps)?.applicationId).toBe("a1");
  });

  it("returns null when nothing matches or no apps", () => {
    expect(match({ from: "x@y.example", subject: "Hi", text: "Hi" }, apps)).toBeNull();
    expect(match({ from: "hr@testco.com", subject: "Hi", text: "Hi" }, [])).toBeNull();
  });

  it("returns null on a tie", () => {
    const two = [
      { id: "a1", companyName: "Testco", title: "Software Engineer" },
      { id: "a3", companyName: "Testco", title: "QA Engineer" },
    ];
    expect(match({ from: "hr@testco.com", subject: "Update", text: "Hello" }, two)).toBeNull();
    expect(match({ from: "hr@testco.com", subject: "QA Engineer update", text: "Hello" }, two)?.applicationId).toBe("a3");
  });

  it("does not match a company name inside another sender word", () => {
    expect(match({ from: "news@metadata.example", subject: "Engineer digest", text: "Hi" }, [{ id: "m", companyName: "Meta", title: "Engineer" }])).toBeNull();
  });

  it("does not match a company name inside another word", () => {
    expect(match({ from: "x@y.example", subject: "Hi", text: "A metadata update" }, [{ id: "m", companyName: "Meta", title: "Engineer" }])).toBeNull();
  });
});

describe.skipIf(!next)("statusFromEmail", () => {
  const to = (kind: string, cur: string) => next(kind, cur) ?? cur;
  it("maps kinds to statuses", () => {
    expect(to("rejection", "applied")).toBe("rejected");
    expect(to("interview", "applied")).toBe("interview");
    expect(to("assessment", "applied")).toBe("interview");
    expect(to("offer", "interview")).toBe("offer");
    expect(to("confirmation", "applied")).toBe("applied");
    expect(to("other", "interview")).toBe("interview");
  });
  it("never moves backwards from offer", () => {
    for (const k of ["rejection", "interview", "assessment", "confirmation", "other"]) expect(to(k, "offer")).toBe("offer");
  });
  it("confirmation does not pull interview back to applied", () => {
    expect(to("confirmation", "interview")).toBe("interview");
  });
});
