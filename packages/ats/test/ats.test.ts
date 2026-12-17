import { describe, expect, it } from "vitest";
import {
  boardApiUrl,
  detectBoardsInHtml,
  detectFromUrl,
  normalizeWorkday,
  parseWorkdayToken,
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

describe("Phase 1 adapters and discovery", async () => {
  const { normalizeWorkable, normalizeSmartRecruiters, detectPlatformLabel, findCareerLinks } = await import("../src/index.js");

  it("normalizes Workable", () => {
    const [p] = normalizeWorkable("acme", {
      name: "Acme",
      jobs: [{ title: "SDE 1", shortcode: "AB12", url: "https://apply.workable.com/acme/j/AB12/", telecommuting: false, locations: [{ city: "Pune", region: "Maharashtra", country: "India" }], description: "<p>2025 batch</p>", published_on: "2026-12-01" }],
    });
    expect(p).toMatchObject({ source: "workable", externalId: "AB12", locationText: "Pune, Maharashtra, India", descriptionText: "2025 batch", companyName: "Acme" });
  });

  it("normalizes SmartRecruiters with details", () => {
    const list = [{ id: "7440001", name: "Graduate Engineer", location: { city: "Chennai", country: "in" }, company: { name: "Bigco" } }];
    const details = new Map([["7440001", { ...list[0]!, applyUrl: "https://jobs.smartrecruiters.com/Bigco/7440001/apply", jobAd: { sections: { jobDescription: { title: "Role", text: "<p>Java</p>" } } } }]]);
    const [p] = normalizeSmartRecruiters("Bigco", list, details);
    expect(p).toMatchObject({ source: "smartrecruiters", locationText: "Chennai, India", applyUrl: "https://jobs.smartrecruiters.com/Bigco/7440001/apply" });
    expect(p!.descriptionText).toContain("Java");
  });

  it("detects Workable and SmartRecruiters links", () => {
    expect(detectFromUrl("https://apply.workable.com/acme/j/AB12/")).toMatchObject({ kind: "workable", board: { ats: "workable", token: "acme" }, postingId: "AB12" });
    expect(detectFromUrl("https://jobs.smartrecruiters.com/Bigco/744000012345-graduate-engineer")).toMatchObject({ kind: "smartrecruiters", board: { token: "Bigco" }, postingId: "744000012345" });
    expect(detectBoardsInHtml('<iframe src="https://apply.workable.com/api/v1/widget/accounts/acme"></iframe>')).toEqual([{ ats: "workable", token: "acme" }]);
  });

  it("labels Indian career platforms", () => {
    expect(detectPlatformLabel("https://acme.darwinbox.in/ms/candidate/careers")).toBe("darwinbox");
    expect(detectPlatformLabel("https://acme.keka.com/careers/")).toBe("keka");
    expect(detectPlatformLabel("https://example.com")).toBeNull();
  });

  it("finds careers links on a homepage", () => {
    const html = '<a href="/about">About</a><a href="/careers">Careers</a><a href="https://twitter.com/jobs">x</a>';
    expect(findCareerLinks(html, "https://www.acme.in/")[0]).toBe("https://www.acme.in/careers");
  });
});

describe("workday", () => {
  it("detects a career site and a posting URL", () => {
    const d = detectFromUrl("https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/India-Bengaluru/Software-Engineer_JR1990001");
    expect(d.board).toEqual({ ats: "workday", token: "nvidia.wd5|NVIDIAExternalCareerSite" });
    expect(d.postingId).toBe("JR1990001");
    expect(detectFromUrl("https://acme.wd3.myworkdayjobs.com/Careers").board).toEqual({ ats: "workday", token: "acme.wd3|Careers" });
  });
  it("finds a Workday board linked from a careers page", () => {
    const refs = detectBoardsInHtml('<a href="https://acme.wd3.myworkdayjobs.com/en-US/External">Open roles</a>');
    expect(refs).toContainEqual({ ats: "workday", token: "acme.wd3|External" });
  });
  it("rejects malformed tokens", () => {
    expect(parseWorkdayToken("acme|")).toBeNull();
    expect(parseWorkdayToken("acme.wd3|a/b")).toBeNull();
    expect(parseWorkdayToken("acme.wd3|External")?.host).toBe("acme.wd3.myworkdayjobs.com");
  });
  it("normalizes list items with their details", () => {
    const list = [{ title: "Graduate Engineer", externalPath: "/job/Pune/Graduate-Engineer_R123", locationsText: "Pune, India" }];
    const details = new Map([["/job/Pune/Graduate-Engineer_R123", { jobPostingInfo: { title: "Graduate Engineer", jobDescription: "<p>2026 batch. Java.</p>", location: "Pune, India", jobReqId: "R123", timeType: "Full time", startDate: "2026-12-01" }, hiringOrganization: { name: "Acme" } }]]);
    const [p] = normalizeWorkday("acme.wd3|External", list, details);
    expect(p).toMatchObject({ source: "workday", externalId: "R123", companyName: "Acme", url: "https://acme.wd3.myworkdayjobs.com/External/job/Pune/Graduate-Engineer_R123", descriptionText: "2026 batch. Java." });
  });
});

describe("fetchBoard network paths (fake fetch)", () => {
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const fakeFetch = (routes: [RegExp, (init?: RequestInit) => Response][]) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      for (const [re, fn] of routes) if (re.test(u)) return fn(init);
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

  it("reads a Workday site: search, then details for India postings only", async () => {
    const posts: unknown[] = [];
    const f = fakeFetch([
      [/\/jobs$/, (init) => (posts.push(JSON.parse(String(init?.body))), json({ total: 2, jobPostings: [{ title: "Graduate Engineer", externalPath: "/job/Pune/Graduate-Engineer_R1", locationsText: "Pune, India" }, { title: "Sales", externalPath: "/job/Berlin/Sales_R2", locationsText: "Berlin" }] }))],
      [/\/job\/Pune\/Graduate-Engineer_R1$/, () => json({ jobPostingInfo: { title: "Graduate Engineer", jobReqId: "R1", jobDescription: "<p>2026 batch</p>", location: "Pune, India" }, hiringOrganization: { name: "Acme" } })],
    ]);
    const r = await fetchBoard({ ats: "workday", token: "acme.wd3|External" }, { fetchImpl: f });
    expect(r.status).toBe("ok");
    expect(r.postings.map((p) => p.externalId)).toEqual(["R1"]);
    expect(posts[0]).toMatchObject({ searchText: "India", limit: 20, offset: 0 });
  });

  it("waits and retries when Workday rate-limits the search", async () => {
    let calls = 0;
    const f = fakeFetch([
      [/\/jobs$/, () => (++calls === 1 ? new Response("", { status: 429 }) : json({ total: 0, jobPostings: [] }))],
    ]);
    const r = await fetchBoard({ ats: "workday", token: "acme.wd3|External" }, { fetchImpl: f, retryWaitMs: 1, paceMs: 0 });
    expect(r.status).toBe("ok");
    expect(calls).toBe(2);
  });

  it("reads a Keka careers portal from the list its own page loads", async () => {
    const seen: string[] = [];
    const f = (async (url: string | URL | Request) => {
      seen.push(String(url));
      return json([
        { id: 149794, title: " Graduate Engineer Trainee ", description: "<p>2026 batch, B.Tech CSE</p>", departmentName: "Engineering", experience: "0 - 1", publishedOn: "2026-12-16T09:46:05Z", jobLocations: [{ name: "Pune", city: "Pune", countryName: "India" }, { name: "Remote", city: "Delhi", countryName: "India" }] },
        { id: null, title: "broken" },
      ]);
    }) as typeof fetch;
    const r = await fetchBoard({ ats: "keka", token: "wingify" }, { fetchImpl: f });
    expect(seen).toEqual(["https://wingify.keka.com/careers/api/jobs/default/active"]);
    expect(r.status).toBe("ok");
    expect(r.postings).toHaveLength(1);
    expect(r.postings[0]).toMatchObject({
      source: "keka",
      externalId: "149794",
      title: "Graduate Engineer Trainee",
      url: "https://wingify.keka.com/careers/jobdetails/149794",
      locationText: "Pune, India; Remote, Delhi, India",
      department: "Engineering",
      postedAt: "2026-12-16T09:46:05Z",
    });
    expect(r.postings[0]!.descriptionText).toContain("2026 batch");
    expect(r.postings[0]!.descriptionText).toContain("Experience: 0 - 1 years");
    expect((await fetchBoard({ ats: "keka", token: "Bad Token" }, { fetchImpl: f })).status).toBe("error");
    expect((await fetchBoard({ ats: "keka", token: "nobody" }, { fetchImpl: (async () => json({ error: "x" })) as typeof fetch })).status).toBe("not_found");
  });

  it("maps Workday 422 to not_found and a bad token to error", async () => {
    expect((await fetchBoard({ ats: "workday", token: "acme.wd3|External" }, { fetchImpl: fakeFetch([[/\/jobs$/, () => new Response("", { status: 422 })]]) })).status).toBe("not_found");
    expect((await fetchBoard({ ats: "workday", token: "nope" }, { fetchImpl: fakeFetch([]) })).status).toBe("error");
  });

  it("reads SmartRecruiters with paging and India details", async () => {
    const f = fakeFetch([
      [/postings\?limit=100&offset=0$/, () => json({ totalFound: 2, content: [{ id: "111111", name: "SDE Intern", location: { country: "in", city: "Bengaluru" }, ref: "x" }, { id: "222222", name: "AE", location: { country: "us", city: "Austin" } }] })],
      [/postings\/111111$/, () => json({ id: "111111", name: "SDE Intern", jobAd: { sections: { jobDescription: { text: "<p>Java</p>" } } }, applyUrl: "https://jobs.smartrecruiters.com/Acme/111111" })],
    ]);
    const r = await fetchBoard({ ats: "smartrecruiters", token: "Acme" }, { fetchImpl: f });
    expect(r.status).toBe("ok");
    expect(r.postings).toHaveLength(2);
    expect(r.postings.find((p) => p.externalId === "111111")?.descriptionText).toContain("Java");
  });

  it("handles 304, 404, 5xx and thrown errors on JSON boards", async () => {
    const etag = '"abc"';
    expect(await fetchBoard({ ats: "greenhouse", token: "x" }, { etag, fetchImpl: fakeFetch([[/greenhouse/, () => new Response(null, { status: 304 })]]) })).toMatchObject({ status: "not_modified", etag });
    expect((await fetchBoard({ ats: "lever", token: "x" }, { fetchImpl: fakeFetch([]) })).status).toBe("not_found");
    expect((await fetchBoard({ ats: "ashby", token: "x" }, { fetchImpl: fakeFetch([[/ashby/, () => new Response("", { status: 503 })]]) })).status).toBe("error");
    expect((await fetchBoard({ ats: "lever", token: "x" }, { fetchImpl: fakeFetch([[/lever/, () => new Response("", { status: 429, headers: { "retry-after": "60" } })]]) })).status).toBe("error");
    const boom = (async () => {
      throw new Error("ECONNRESET");
    }) as typeof fetch;
    expect(await fetchBoard({ ats: "workable", token: "x" }, { fetchImpl: boom })).toMatchObject({ status: "error", error: "ECONNRESET" });
  });

  it("builds API URLs for every board type", () => {
    expect(boardApiUrl({ ats: "workable", token: "acme" })).toContain("apply.workable.com");
    expect(boardApiUrl({ ats: "smartrecruiters", token: "Acme" })).toContain("api.smartrecruiters.com");
    expect(boardApiUrl({ ats: "workday", token: "acme.wd3|External" })).toBe("https://acme.wd3.myworkdayjobs.com/wday/cxs/acme/External/jobs");
  });
});

describe("Keka detection", () => {
  it("finds a Keka portal in a URL or a careers page, but not Keka's own site", () => {
    expect(detectFromUrl("https://cropinhrms.keka.com/careers/jobdetails/1234")).toMatchObject({ board: { ats: "keka", token: "cropinhrms" }, postingId: "1234", kind: "keka" });
    expect(detectFromUrl("https://www.keka.com/careers").board).toBeNull();
    expect(detectBoardsInHtml('<script src="https://signzy.keka.com/careers/api/embedjobs/js/abc"></script><a href="https://www.keka.com/careers">x</a>')).toEqual([{ ats: "keka", token: "signzy" }]);
  });
});
