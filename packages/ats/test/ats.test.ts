import { describe, expect, it } from "vitest";
import {
  detectBoardsInHtml,
  detectFromUrl,
  fetchBoard,
  htmlToText,
  normalizeAshby,
  normalizeGreenhouse,
  normalizeLever,
  parseJsonLdJobs,
} from "../src/index.js";

// Synthetic fixtures shaped like the real public feeds (checked against live responses Dec 2026).
const greenhouse = {
  jobs: [
    {
      id: 101,
      title: " Software Engineer, New Grad ",
      absolute_url: "https://boards.greenhouse.io/acme/jobs/101",
      updated_at: "2026-12-10T10:00:00-05:00",
      first_published: "2026-12-09T10:00:00-05:00",
      location: { name: "Bengaluru" },
      offices: [{ name: "Bangalore", location: "Bengaluru, Karnataka, India" }],
      company_name: "Acme",
      application_deadline: "2026-12-31",
      content: "&lt;p&gt;Open to &lt;strong&gt;2026 batch&lt;/strong&gt;.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;React&lt;/li&gt;&lt;/ul&gt;",
      departments: [{ name: "Engineering" }],
    },
  ],
};

const lever = [
  {
    id: "abc-123",
    text: "SDE Intern",
    hostedUrl: "https://jobs.lever.co/acme/abc-123",
    applyUrl: "https://jobs.lever.co/acme/abc-123/apply",
    createdAt: 1765000000000,
    country: "IN",
    workplaceType: "hybrid",
    categories: { location: "Pune", commitment: "Intern", team: "Platform", allLocations: ["Pune"] },
    descriptionPlain: "Stipend: ₹30,000 per month.",
    lists: [{ text: "Requirements", content: "<li>Java</li><li>SQL</li>" }],
    additionalPlain: "",
  },
];

const ashby = {
  jobs: [
    {
      id: "u-1",
      title: "Backend Engineer",
      jobUrl: "https://jobs.ashbyhq.com/acme/u-1",
      applyUrl: "https://jobs.ashbyhq.com/acme/u-1/application",
      location: "Hyderabad",
      address: { postalAddress: { addressLocality: "Hyderabad", addressCountry: "India" } },
      secondaryLocations: [],
      isRemote: false,
      isListed: true,
      descriptionPlain: "0-1 years of experience with Go or Node.js.",
      publishedAt: "2026-12-01T00:00:00Z",
    },
    { id: "u-2", title: "Hidden", jobUrl: "x", isListed: false },
  ],
};

describe("normalizers", () => {
  it("greenhouse: decodes escaped HTML, merges offices, keeps deadline", () => {
    const [p] = normalizeGreenhouse("acme", greenhouse);
    expect(p).toMatchObject({ source: "greenhouse", externalId: "101", title: "Software Engineer, New Grad", companyName: "Acme", deadline: "2026-12-31" });
    expect(p!.locationText).toContain("India");
    expect(p!.descriptionText).toContain("Open to 2026 batch.");
    expect(p!.descriptionText).toContain("• React");
  });

  it("lever: adds country and list sections", () => {
    const [p] = normalizeLever("acme", lever as never);
    expect(p!.locationText).toBe("Pune, India");
    expect(p!.descriptionText).toMatch(/Requirements\n• Java/);
    expect(p!.applyUrl).toMatch(/\/apply$/);
  });

  it("ashby: skips unlisted jobs and appends country", () => {
    const ps = normalizeAshby("acme", ashby as never);
    expect(ps).toHaveLength(1);
    expect(ps[0]!.locationText).toBe("Hyderabad, India");
  });
});

describe("fetchBoard", () => {
  const fake = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    (async () => new Response(status === 304 ? null : JSON.stringify(body), { status, headers })) as unknown as typeof fetch;

  it("returns postings and etag", async () => {
    const r = await fetchBoard({ ats: "greenhouse", token: "acme" }, { fetchImpl: fake(200, greenhouse, { etag: '"v1"' }) });
    expect(r.status).toBe("ok");
    expect(r.etag).toBe('"v1"');
    expect(r.postings).toHaveLength(1);
  });
  it("handles 304 and 404 without throwing", async () => {
    expect((await fetchBoard({ ats: "lever", token: "x" }, { etag: '"v1"', fetchImpl: fake(304, null) })).status).toBe("not_modified");
    expect((await fetchBoard({ ats: "ashby", token: "x" }, { fetchImpl: fake(404, {}) })).status).toBe("not_found");
  });
  it("turns network errors into an error result", async () => {
    const boom = (async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    const r = await fetchBoard({ ats: "lever", token: "x" }, { fetchImpl: boom });
    expect(r).toMatchObject({ status: "error", error: "ECONNRESET" });
  });
});

describe("JSON-LD", () => {
  it("reads JobPosting, including @graph and remote requirements", () => {
    const html = `<html><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"X"},{"@type":"JobPosting","title":"Graduate Engineer Trainee","description":"&lt;p&gt;2025 passouts&lt;/p&gt;","datePosted":"2026-12-01","validThrough":"2026-12-20","hiringOrganization":{"name":"Desi Corp"},"jobLocation":{"address":{"addressLocality":"Noida","addressCountry":"IN"}},"identifier":{"value":"GET-9"}}]}</script>
    <script type="application/ld+json">{ broken json </script></html>`;
    const [p] = parseJsonLdJobs(html, "https://desi.example/careers/get-9");
    expect(p).toMatchObject({ source: "jsonld", externalId: "GET-9", title: "Graduate Engineer Trainee", companyName: "Desi Corp", locationText: "Noida, India", deadline: "2026-12-20" });
    expect(p!.descriptionText).toBe("2025 passouts");
  });
});

describe("detection", () => {
  it.each([
    ["https://boards.greenhouse.io/acme/jobs/123", "greenhouse", "acme", "123"],
    ["https://job-boards.greenhouse.io/acme/jobs/456?gh_src=x", "greenhouse", "acme", "456"],
    ["https://jobs.lever.co/acme/abc-123/apply", "lever", "acme", "abc-123"],
    ["https://jobs.ashbyhq.com/acme/u-1", "ashby", "acme", "u-1"],
  ])("%s", (url, kind, token, id) => {
    const d = detectFromUrl(url);
    expect(d.kind).toBe(kind);
    expect(d.board?.token).toBe(token);
    expect(d.postingId).toBe(id);
  });
  it("recognises Google Forms and unknown links", () => {
    expect(detectFromUrl("https://forms.gle/abc").kind).toBe("google_form");
    expect(detectFromUrl("https://example.com/careers").kind).toBe("unknown");
    expect(detectFromUrl("not a url").kind).toBe("unknown");
  });
  it("finds embedded boards in a careers page", () => {
    const html = `<iframe src="https://boards.greenhouse.io/embed/job_board?for=acme"></iframe><a href="https://jobs.lever.co/beta/">x</a>`;
    expect(detectBoardsInHtml(html)).toEqual([{ ats: "greenhouse", token: "acme" }, { ats: "lever", token: "beta" }]);
  });
});

describe("htmlToText", () => {
  it("drops scripts and keeps structure", () => {
    expect(htmlToText("<p>Hi&nbsp;there</p><script>alert(1)</script><ul><li>A</li></ul>")).toBe("Hi there\n\n• A");
  });
});
