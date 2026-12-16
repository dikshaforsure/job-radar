import { describe, expect, it } from "vitest";
import { assertSafeUrl, isPublicIp, UnsafeUrlError } from "../src/lib/safeFetch.js";
import { keepGrounded, quoteIsInSource } from "../src/lib/grounding.js";
import { diversify } from "../src/services/feed.js";
import { ruleResumeDraft } from "../src/services/resume.js";

describe("SSRF guard", () => {
  it.each(["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "::1", "::ffff:127.0.0.1", "100.64.0.1", "0.0.0.0", "fd00::1"])("blocks %s", (ip) =>
    expect(isPublicIp(ip)).toBe(false),
  );
  it.each(["8.8.8.8", "104.16.1.1", "2606:4700::1111"])("allows %s", (ip) => expect(isPublicIp(ip)).toBe(true));
  it.each([
    "file:///etc/passwd",
    "http://localhost/admin",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/",
    "https://example.com:8443/",
    "http://user:pass@example.com/",
    "http://metadata.google.internal/",
    "not a url",
  ])("rejects %s", (u) => expect(() => assertSafeUrl(u)).toThrow(UnsafeUrlError));
  it("accepts a normal careers page", () => expect(assertSafeUrl("https://careers.example.com/jobs/1").hostname).toBe("careers.example.com"));
});

describe("grounding", () => {
  const src = "Built a React dashboard with Node.js and Postgres – deployed on Render.";
  it("matches despite case, spacing and dash differences", () => expect(quoteIsInSource("react dashboard with  node.js", src)).toBe(true));
  it("rejects invented quotes", () => expect(quoteIsInSource("led a team of 10 engineers", src)).toBe(false));
  it("drops ungrounded claims", () => {
    const r = keepGrounded([{ quote: "Postgres - deployed on Render" }, { quote: "Kubernetes in production" }], src);
    expect(r.kept).toHaveLength(1);
    expect(r.dropped).toBe(1);
  });
});

describe("feed diversity", () => {
  it("caps a company at 2 in the top 10", () => {
    const list = [..."AAAAABCD"].map((c, i) => ({ companyName: c, i }));
    const out = diversify(list, 2, 10);
    expect(out.slice(0, 5).map((x) => x.companyName)).toEqual(["A", "A", "B", "C", "D"]);
    expect(out).toHaveLength(8);
  });
});

describe("resume rules fallback", () => {
  it("pulls education, CGPA, skills and GitHub without AI", () => {
    const d = ruleResumeDraft(`Asha Verma
github.com/asha-dev
Education
B.Tech in Computer Science and Engineering, 2022 - 2026, CGPA: 8.4/10
Skills: React, Node.js, PostgreSQL, Docker, Python`);
    expect(d.degree).toMatch(/B\.?Tech/);
    expect(d.graduationYear).toBe(2026);
    expect(d.cgpa).toBe(8.4);
    expect(d.githubUsername).toBe("asha-dev");
    expect(d.skills).toEqual(expect.arrayContaining(["React", "Node.js", "PostgreSQL", "Docker", "Python"]));
  });
});
