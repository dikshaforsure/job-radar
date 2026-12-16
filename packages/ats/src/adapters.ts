import { htmlToText } from "./html.js";
import { getJson } from "./http.js";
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

export function boardApiUrl(ref: BoardRef): string {
  const t = encodeURIComponent(ref.token);
  switch (ref.ats) {
    case "greenhouse":
      return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`;
    case "lever":
      return `https://api.lever.co/v0/postings/${t}?mode=json`;
    case "ashby":
      return `https://api.ashbyhq.com/posting-api/job-board/${t}?includeCompensation=true`;
  }
}

/** Fetch every open posting on one company's board. */
export async function fetchBoard(ref: BoardRef, opts: { etag?: string | null; fetchImpl?: typeof fetch } = {}): Promise<FetchResult> {
  try {
    const res = await getJson<unknown>(boardApiUrl(ref), opts);
    if (res.status === 304) return { status: "not_modified", postings: [], etag: res.etag };
    if (res.status === 404) return { status: "not_found", postings: [], etag: null };
    if (!res.data) return { status: "error", postings: [], etag: null, error: `HTTP ${res.status}` };
    const postings =
      ref.ats === "greenhouse"
        ? normalizeGreenhouse(ref.token, res.data as { jobs?: GhJob[] })
        : ref.ats === "lever"
          ? normalizeLever(ref.token, res.data as LeverJob[])
          : normalizeAshby(ref.token, res.data as { jobs?: AshbyJob[] });
    return { status: "ok", postings, etag: res.etag };
  } catch (e) {
    return { status: "error", postings: [], etag: null, error: e instanceof Error ? e.message : String(e) };
  }
}
