import { htmlToText } from "./html.js";
import { getJson, postJson } from "./http.js";
import type { BoardRef, FetchResult, NormalizedPosting } from "./types.js";

// ---------- Greenhouse: https://developers.greenhouse.io/job-board.html ----------
interface GhJob {
  id: number;
  title: string;
  absolute_url: string;
  updated_at?: string;
  first_published?: string;
  location?: { name?: string };
  content?: string;
  departments?: { name: string }[];
  offices?: { name?: string; location?: string | null }[];
  company_name?: string;
  application_deadline?: string | null;
}

export function normalizeGreenhouse(token: string, data: { jobs?: GhJob[] }): NormalizedPosting[] {
  return (data.jobs ?? []).map((j) => ({
    source: "greenhouse" as const,
    externalId: String(j.id),
    title: j.title.trim(),
    url: j.absolute_url,
    applyUrl: j.absolute_url,
    locationText: [j.location?.name, ...(j.offices ?? []).map((o) => o.location || o.name)].filter(Boolean).join(" / "),
    department: j.departments?.[0]?.name ?? null,
    deadline: j.application_deadline ?? null,
    employmentType: null,
    postedAt: j.first_published ?? j.updated_at ?? null,
    descriptionText: htmlToText(j.content ?? ""),
    companyName: j.company_name ?? token,
  }));
}

// ---------- Lever: https://github.com/lever/postings-api ----------
interface LeverJob {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  categories?: { location?: string; commitment?: string; team?: string; allLocations?: string[] };
  workplaceType?: string;
  country?: string;
  descriptionPlain?: string;
  lists?: { text: string; content: string }[];
  additionalPlain?: string;
}

export function normalizeLever(token: string, data: LeverJob[]): NormalizedPosting[] {
  return (Array.isArray(data) ? data : []).map((j) => {
    const lists = (j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join("\n\n");
    const locs = j.categories?.allLocations?.length ? j.categories.allLocations.join(" / ") : (j.categories?.location ?? "");
    return {
      source: "lever" as const,
      externalId: j.id,
      title: j.text.trim(),
      url: j.hostedUrl,
      applyUrl: j.applyUrl ?? j.hostedUrl,
      locationText: [locs && j.country === "IN" ? `${locs}, India` : locs, j.workplaceType === "remote" ? "Remote" : ""].filter(Boolean).join(" / "),
      department: j.categories?.team ?? null,
      deadline: null,
      employmentType: j.categories?.commitment ?? null,
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      descriptionText: [j.descriptionPlain ?? "", lists, j.additionalPlain ?? ""].filter(Boolean).join("\n\n").trim(),
      companyName: token,
    };
  });
}

// ---------- Ashby: https://developers.ashbyhq.com/docs/public-job-posting-api ----------
interface AshbyJob {
  id: string;
  title: string;
  jobUrl: string;
  applyUrl?: string;
  location?: string;
  secondaryLocations?: { location: string }[];
  isRemote?: boolean;
  workplaceType?: string;
  department?: string;
  employmentType?: string;
  publishedAt?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  isListed?: boolean;
  address?: { postalAddress?: { addressLocality?: string; addressCountry?: string } };
}

export function normalizeAshby(token: string, data: { jobs?: AshbyJob[] }): NormalizedPosting[] {
  return (data.jobs ?? [])
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const country = j.address?.postalAddress?.addressCountry;
      const locs = [j.location && country && !j.location.includes(country) ? `${j.location}, ${country}` : j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)].filter(Boolean);
      if (j.isRemote || j.workplaceType === "Remote") locs.push("Remote");
      return {
        source: "ashby" as const,
        externalId: j.id,
        title: j.title.trim(),
        url: j.jobUrl,
        applyUrl: j.applyUrl ?? j.jobUrl,
        locationText: locs.join(" / "),
        department: j.department ?? null,
        deadline: null,
        employmentType: j.employmentType ?? null,
        postedAt: j.publishedAt ?? null,
        descriptionText: j.descriptionPlain?.trim() || htmlToText(j.descriptionHtml ?? ""),
        companyName: token,
      };
    });
}

// ---------- Workable: public widget API (apply.workable.com/api/v1/widget/accounts/{sub}) ----------
interface WorkableJob {
  title: string;
  shortcode: string;
  url?: string;
  shortlink?: string;
  application_url?: string;
  employment_type?: string;
  telecommuting?: boolean;
  department?: string;
  published_on?: string;
  created_at?: string;
  country?: string;
  city?: string;
  state?: string;
  locations?: { country?: string; city?: string; region?: string; hidden?: boolean }[];
  description?: string;
}

export function normalizeWorkable(token: string, data: { name?: string; jobs?: WorkableJob[] }): NormalizedPosting[] {
  return (data.jobs ?? []).map((j) => {
    const places = j.locations?.length ? j.locations.filter((l) => !l.hidden) : [{ city: j.city, region: j.state, country: j.country }];
    const locs = places.map((l) => [l.city, l.region, l.country].filter(Boolean).join(", ")).filter(Boolean);
    if (j.telecommuting) locs.push("Remote");
    const url = j.url ?? j.shortlink ?? `https://apply.workable.com/${token}/j/${j.shortcode}/`;
    return {
      source: "workable" as const,
      externalId: j.shortcode,
      title: j.title.trim(),
      url,
      applyUrl: j.application_url ?? url,
      locationText: locs.join(" / "),
      department: j.department || null,
      deadline: null,
      employmentType: j.employment_type ?? null,
      postedAt: j.published_on ?? j.created_at ?? null,
      descriptionText: htmlToText(j.description ?? ""),
      companyName: data.name ?? token,
    };
  });
}

// ---------- SmartRecruiters: https://developers.smartrecruiters.com/docs/posting-api ----------
interface SrPosting {
  id: string;
  name: string;
  releasedDate?: string;
  company?: { identifier?: string; name?: string };
  location?: { city?: string; region?: string; country?: string; remote?: boolean; fullLocation?: string };
  department?: { label?: string };
  typeOfEmployment?: { label?: string };
}
interface SrDetail extends SrPosting {
  applyUrl?: string;
  postingUrl?: string;
  jobAd?: { sections?: Record<string, { title?: string; text?: string } | undefined> };
}

export function normalizeSmartRecruiters(token: string, list: SrPosting[], details: Map<string, SrDetail> = new Map()): NormalizedPosting[] {
  return list.map((p) => {
    const d = details.get(p.id);
    const loc = p.location;
    const place = loc?.fullLocation || [loc?.city, loc?.region, loc?.country === "in" ? "India" : loc?.country?.toUpperCase()].filter(Boolean).join(", ");
    const sections = d?.jobAd?.sections ?? {};
    const text = ["jobDescription", "qualifications", "additionalInformation"]
      .map((k) => sections[k])
      .filter((x): x is { title?: string; text?: string } => !!x?.text)
      .map((x) => `${x.title ?? ""}\n${htmlToText(x.text!)}`.trim())
      .join("\n\n");
    const url = d?.postingUrl ?? `https://jobs.smartrecruiters.com/${encodeURIComponent(token)}/${p.id}`;
    return {
      source: "smartrecruiters" as const,
      externalId: p.id,
      title: p.name.trim(),
      url,
      applyUrl: d?.applyUrl ?? url,
      locationText: [place, loc?.remote ? "Remote" : ""].filter(Boolean).join(" / "),
      department: p.department?.label ?? null,
      deadline: null,
      employmentType: p.typeOfEmployment?.label ?? null,
      postedAt: p.releasedDate ?? null,
      descriptionText: text,
      companyName: p.company?.name ?? token,
    };
  });
}

/** Posting descriptions cost one request each, so only India and remote roles get them. */
const SR_DETAIL_LIMIT = 40;

async function fetchSmartRecruiters(ref: BoardRef, opts: { fetchImpl?: typeof fetch }): Promise<FetchResult> {
  const t = encodeURIComponent(ref.token);
  const list: SrPosting[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const res = await getJson<{ content?: SrPosting[]; totalFound?: number }>(`https://api.smartrecruiters.com/v1/companies/${t}/postings?limit=100&offset=${offset}`, opts);
    if (res.status === 404) return { status: "not_found", postings: [], etag: null };
    if (!res.data) return { status: "error", postings: [], etag: null, error: `HTTP ${res.status}` };
    list.push(...(res.data.content ?? []));
    if (!res.data.content?.length || list.length >= (res.data.totalFound ?? 0)) break;
  }
  const details = new Map<string, SrDetail>();
  const wanted = list.filter((p) => p.location?.country === "in" || p.location?.remote).slice(0, SR_DETAIL_LIMIT);
  for (const p of wanted) {
    const d = await getJson<SrDetail>(`https://api.smartrecruiters.com/v1/companies/${t}/postings/${encodeURIComponent(p.id)}`, opts).catch(() => null);
    if (d?.data) details.set(p.id, d.data);
  }
  return { status: "ok", postings: normalizeSmartRecruiters(ref.token, list, details), etag: null };
}

// ---------- Workday: the JSON API behind every public *.myworkdayjobs.com career site ----------
// Token is "tenant.wdN|Site", e.g. "nvidia.wd5|NVIDIAExternalCareerSite".
interface WdListItem {
  title: string;
  externalPath: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
}
interface WdDetail {
  jobPostingInfo?: {
    id?: string;
    title?: string;
    jobDescription?: string;
    location?: string;
    additionalLocations?: string[];
    startDate?: string;
    timeType?: string;
    jobReqId?: string;
    externalUrl?: string;
    country?: { descriptor?: string };
  };
  hiringOrganization?: { name?: string };
}

export function parseWorkdayToken(token: string): { host: string; tenant: string; site: string } | null {
  const [hostPart, site] = token.split("|");
  const m = hostPart?.match(/^([a-z0-9-]+)\.(wd\d+)$/i);
  if (!m || !site || !/^[A-Za-z0-9_-]+$/.test(site)) return null;
  return { host: `${m[1]!.toLowerCase()}.${m[2]!.toLowerCase()}.myworkdayjobs.com`, tenant: m[1]!.toLowerCase(), site };
}

const WD_PAGE = 20;
const WD_MAX_PAGES = 5;
const WD_DETAIL_LIMIT = 40;
const INDIA_HINT = /india|bengaluru|bangalore|hyderabad|pune|chennai|mumbai|gurgaon|gurugram|noida|delhi|kolkata|ahmedabad|kochi|coimbatore|jaipur|chandigarh|remote/i;

export function normalizeWorkday(token: string, list: WdListItem[], details: Map<string, WdDetail>): NormalizedPosting[] {
  const t = parseWorkdayToken(token);
  if (!t) return [];
  return list.map((j) => {
    const d = details.get(j.externalPath)?.jobPostingInfo;
    const url = d?.externalUrl ?? `https://${t.host}/${t.site}${j.externalPath}`;
    const id = d?.jobReqId ?? j.bulletFields?.[0] ?? j.externalPath.split("/").pop() ?? j.externalPath;
    return {
      source: "workday" as const,
      externalId: id,
      title: (d?.title ?? j.title).trim(),
      url,
      applyUrl: url.replace(/\/?$/, "/apply"),
      locationText: [d?.location ?? j.locationsText, ...(d?.additionalLocations ?? []), d?.country?.descriptor].filter(Boolean).join(" / "),
      department: null,
      deadline: null,
      employmentType: d?.timeType ?? null,
      postedAt: d?.startDate ?? null,
      descriptionText: htmlToText(d?.jobDescription ?? ""),
      companyName: details.get(j.externalPath)?.hiringOrganization?.name ?? t.tenant,
    };
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Workday rate-limits bursts (HTTP 429): wait and try again twice, more slowly each time. */
async function politely<T extends { status: number }>(call: () => Promise<T>, waitMs = 3000): Promise<T> {
  let res = await call();
  for (let i = 1; i <= 2 && res.status === 429; i++) {
    await sleep(waitMs * i);
    res = await call();
  }
  return res;
}

/** Search the site for India roles (Workday search matches locations), then read details for the likely India ones. */
async function fetchWorkday(ref: BoardRef, opts: { fetchImpl?: typeof fetch; paceMs?: number; retryWaitMs?: number }): Promise<FetchResult> {
  const t = parseWorkdayToken(ref.token);
  if (!t) return { status: "error", postings: [], etag: null, error: "bad workday token" };
  const base = `https://${t.host}/wday/cxs/${t.tenant}/${t.site}`;
  const list: WdListItem[] = [];
  for (let page = 0; page < WD_MAX_PAGES; page++) {
    const res = await politely(() => postJson<{ total?: number; jobPostings?: WdListItem[] }>(`${base}/jobs`, { appliedFacets: {}, limit: WD_PAGE, offset: page * WD_PAGE, searchText: "India" }, opts), opts.retryWaitMs);
    if (res.status === 404 || res.status === 422) return { status: "not_found", postings: [], etag: null };
    if (!res.data) return { status: "error", postings: [], etag: null, error: `HTTP ${res.status}` };
    list.push(...(res.data.jobPostings ?? []));
    if (!res.data.jobPostings?.length || list.length >= (res.data.total ?? 0)) break;
  }
  const details = new Map<string, WdDetail>();
  for (const j of list.filter((x) => INDIA_HINT.test(x.locationsText ?? "") || /locations/i.test(x.locationsText ?? "")).slice(0, WD_DETAIL_LIMIT)) {
    const d = await politely(() => getJson<WdDetail>(`${base}${j.externalPath}`, opts), opts.retryWaitMs).catch(() => null);
    if (d?.status === 429) break; // still limited: keep what we have and come back on the next poll
    if (d?.data) details.set(j.externalPath, d.data);
    if (opts.paceMs !== 0) await sleep(opts.paceMs ?? 150);
  }
  // Only postings we could read in full: a title alone can't be checked for eligibility.
  return { status: "ok", postings: normalizeWorkday(ref.token, list.filter((j) => details.has(j.externalPath)), details), etag: null };
}

// ---------- Keka: the JSON the company's own {sub}.keka.com/careers page loads ----------
// robots.txt on every Keka portal allows /careers; the list carries full descriptions, so one request per poll.
interface KekaJob {
  id: number | string;
  title: string;
  description?: string;
  departmentName?: string | null;
  jobLocations?: { name?: string | null; city?: string | null; state?: string | null; countryName?: string | null }[];
  experience?: string | null;
  publishedOn?: string | null;
}

const KEKA_TOKEN = /^[a-z0-9-]{1,63}$/;

export function normalizeKeka(token: string, data: KekaJob[]): NormalizedPosting[] {
  return data
    .filter((j) => j && j.id != null && j.title)
    .map((j) => {
      const places = (j.jobLocations ?? []).map((l) => {
        const city = l.city || l.name || "";
        const remote = /remote/i.test(l.name ?? "") ? "Remote" : "";
        return [remote, city, l.countryName].filter(Boolean).join(", ");
      });
      const url = `https://${token}.keka.com/careers/jobdetails/${encodeURIComponent(String(j.id))}`;
      const exp = j.experience ? `\n\nExperience: ${j.experience} years` : "";
      return {
        source: "keka" as const,
        externalId: String(j.id),
        title: j.title.trim(),
        url,
        applyUrl: url,
        locationText: [...new Set(places)].join("; "),
        department: j.departmentName || null,
        deadline: null,
        employmentType: null,
        postedAt: j.publishedOn ?? null,
        descriptionText: htmlToText(j.description ?? "") + exp,
        companyName: null,
      };
    });
}

export function boardApiUrl(ref: BoardRef): string {
  const t = encodeURIComponent(ref.token);
  switch (ref.ats) {
    case "greenhouse":
      return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`;
    case "lever":
      return `https://api.lever.co/v0/postings/${t}?mode=json`;
    case "ashby":
      return `https://api.ashbyhq.com/posting-api/job-board/${t}?includeCompensation=true`;
    case "workable":
      return `https://apply.workable.com/api/v1/widget/accounts/${t}?details=true`;
    case "smartrecruiters":
      return `https://api.smartrecruiters.com/v1/companies/${t}/postings?limit=100`;
    case "keka":
      return KEKA_TOKEN.test(ref.token) ? `https://${ref.token}.keka.com/careers/api/jobs/default/active` : "";
    case "workday": {
      const w = parseWorkdayToken(ref.token);
      return w ? `https://${w.host}/wday/cxs/${w.tenant}/${w.site}/jobs` : "";
    }
  }
}

/** Fetch every open posting on one company's board. */
export async function fetchBoard(ref: BoardRef, opts: { etag?: string | null; fetchImpl?: typeof fetch; paceMs?: number; retryWaitMs?: number } = {}): Promise<FetchResult> {
  try {
    if (ref.ats === "smartrecruiters") return await fetchSmartRecruiters(ref, opts);
    if (ref.ats === "workday") return await fetchWorkday(ref, opts);
    if (ref.ats === "keka" && !KEKA_TOKEN.test(ref.token)) return { status: "error", postings: [], etag: null, error: "bad keka token" };
    const res = await getJson<unknown>(boardApiUrl(ref), opts);
    if (res.status === 304) return { status: "not_modified", postings: [], etag: res.etag };
    if (res.status === 404) return { status: "not_found", postings: [], etag: null };
    if (!res.data) return { status: "error", postings: [], etag: null, error: `HTTP ${res.status}` };
    // An unknown Keka subdomain answers with an HTML page, not a list.
    if (ref.ats === "keka" && !Array.isArray(res.data)) return { status: "not_found", postings: [], etag: null };
    const postings =
      ref.ats === "keka"
        ? normalizeKeka(ref.token, res.data as KekaJob[])
        : ref.ats === "greenhouse"
        ? normalizeGreenhouse(ref.token, res.data as { jobs?: GhJob[] })
        : ref.ats === "lever"
          ? normalizeLever(ref.token, res.data as LeverJob[])
          : ref.ats === "workable"
            ? normalizeWorkable(ref.token, res.data as { name?: string; jobs?: WorkableJob[] })
            : normalizeAshby(ref.token, res.data as { jobs?: AshbyJob[] });
    return { status: "ok", postings, etag: res.etag };
  } catch (e) {
    return { status: "error", postings: [], etag: null, error: e instanceof Error ? e.message : String(e) };
  }
}
