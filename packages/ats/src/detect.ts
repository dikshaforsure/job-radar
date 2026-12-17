import type { BoardRef } from "./types.js";

export interface DetectedLink {
  board: BoardRef | null;
  /** Posting id within the board, when the URL points at one job. */
  postingId: string | null;
  kind: "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "workday" | "keka" | "google_form" | "unknown";
}

/** Recognise well-known apply-link formats so a pasted link maps straight to an official feed. */
export function detectFromUrl(raw: string): DetectedLink {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { board: null, postingId: null, kind: "unknown" };
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host.endsWith(".greenhouse.io")) {
    // /{token}/jobs/{id}  or  /embed/job_app?for={token}&token={id}
    if (parts[0] === "embed") {
      const token = u.searchParams.get("for");
      return { board: token ? { ats: "greenhouse", token } : null, postingId: u.searchParams.get("token"), kind: "greenhouse" };
    }
    const token = parts[0];
    const jobIdx = parts.indexOf("jobs");
    return { board: token ? { ats: "greenhouse", token } : null, postingId: jobIdx >= 0 ? (parts[jobIdx + 1] ?? null) : null, kind: "greenhouse" };
  }
  const ghJid = u.searchParams.get("gh_jid");
  if (ghJid) return { board: null, postingId: ghJid, kind: "greenhouse" };

  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    return { board: parts[0] ? { ats: "lever", token: parts[0] } : null, postingId: parts[1] ?? null, kind: "lever" };
  }
  if (host === "jobs.ashbyhq.com") {
    return { board: parts[0] ? { ats: "ashby", token: decodeURIComponent(parts[0]) } : null, postingId: parts[1] ?? null, kind: "ashby" };
  }
  if (host === "apply.workable.com" && parts[0] && parts[0] !== "api") {
    const jIdx = parts.indexOf("j");
    return { board: { ats: "workable", token: parts[0] }, postingId: jIdx >= 0 ? (parts[jIdx + 1] ?? null) : null, kind: "workable" };
  }
  const wkSub = host.match(/^([a-z0-9-]+)\.workable\.com$/);
  if (wkSub && !["www", "apply", "jobs", "help"].includes(wkSub[1]!)) {
    const jIdx = parts.indexOf("j");
    return { board: { ats: "workable", token: wkSub[1]! }, postingId: jIdx >= 0 ? (parts[jIdx + 1] ?? null) : null, kind: "workable" };
  }
  if ((host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") && parts[0]) {
    const id = parts[1]?.match(/^(\d{6,})/)?.[1] ?? null;
    return { board: { ats: "smartrecruiters", token: parts[0] }, postingId: id, kind: "smartrecruiters" };
  }
  const wd = host.match(/^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
  if (wd) {
    const p = /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] ?? "") ? parts.slice(1) : parts;
    if (p[0] && p[0] !== "wday") {
      const jIdx = p.indexOf("job");
      const last = jIdx >= 0 ? p[p.length - 1] : null;
      return { board: { ats: "workday", token: `${wd[1]}.${wd[2]}|${p[0]}` }, postingId: last?.match(/_([A-Za-z0-9-]+)$/)?.[1] ?? null, kind: "workday" };
    }
  }
  const keka = host.match(/^([a-z0-9-]+)\.keka\.com$/);
  if (keka && !KEKA_RESERVED.has(keka[1]!) && parts[0] === "careers") {
    const id = parts[1] === "jobdetails" ? (parts[2]?.match(/^\d+$/)?.[0] ?? null) : null;
    return { board: { ats: "keka", token: keka[1]! }, postingId: id, kind: "keka" };
  }
  if ((host === "docs.google.com" && parts[0] === "forms") || host === "forms.gle") {
    return { board: null, postingId: null, kind: "google_form" };
  }
  return { board: null, postingId: null, kind: "unknown" };
}

/** Find embedded ATS boards inside a careers-page HTML (iframes, links, script embeds). */
export function detectBoardsInHtml(html: string): BoardRef[] {
  const refs = new Map<string, BoardRef>();
  const add = (ats: BoardRef["ats"], token: string | undefined) => {
    if (!token || !/^[a-z0-9][a-z0-9._|-]{0,80}$/i.test(token)) return;
    refs.set(`${ats}:${token.toLowerCase()}`, { ats, token });
  };
  for (const m of html.matchAll(/(?:job-)?boards(?:-api)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=|v1\/boards\/)?([a-z0-9_-]+)/gi)) {
    if (!["embed", "v1"].includes(m[1]!.toLowerCase())) add("greenhouse", m[1]);
  }
  for (const m of html.matchAll(/jobs\.lever\.co\/([a-z0-9_.-]+)/gi)) add("lever", m[1]);
  for (const m of html.matchAll(/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/gi)) add("ashby", decodeURIComponent(m[1]!));
  for (const m of html.matchAll(/apply\.workable\.com\/(?:api\/v1\/widget\/accounts\/)?([a-z0-9_-]+)/gi)) if (m[1]!.toLowerCase() !== "api") add("workable", m[1]);
  for (const m of html.matchAll(/(?:jobs|careers)\.smartrecruiters\.com\/([a-z0-9_-]+)/gi)) add("smartrecruiters", m[1]);
  for (const m of html.matchAll(/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/g))
    if (m[3] !== "wday") add("workday", `${m[1]!.toLowerCase()}.${m[2]!.toLowerCase()}|${m[3]}`);
  for (const m of html.matchAll(/([a-z0-9-]+)\.keka\.com\/careers/gi)) if (!KEKA_RESERVED.has(m[1]!.toLowerCase())) add("keka", m[1]!.toLowerCase());
  return [...refs.values()];
}

/** keka.com subdomains that are Keka's own, not a company's careers portal. */
const KEKA_RESERVED = new Set(["www", "app", "cdn", "help", "blog", "developers", "api"]);

/**
 * Career platforms we can recognise but not read through a public feed. They are labelled in the
 * import report so the admin knows why a page has no jobs; JSON-LD is still tried on them.
 */
const PLATFORMS: [string, RegExp][] = [
  ["darwinbox", /[a-z0-9-]+\.darwinbox\.(?:in|com)/i],
  ["keka", /[a-z0-9-]+\.keka\.com\/careers|keka\.com\/careers/i],
  ["zoho_recruit", /zohorecruit\.(?:com|in)|recruit\.zoho\.(?:com|in)/i],
  ["workday", /myworkdayjobs\.com|wd\d+\.myworkday/i],
  ["successfactors", /successfactors\.(?:com|eu)|jobs\.sap\.com|career\d*\.successfactors/i],
  ["oracle_hcm", /oraclecloud\.com\/hcmUI\/CandidateExperience/i],
  ["taleo", /taleo\.net/i],
  ["icims", /icims\.com/i],
  ["freshteam", /freshteam\.com/i],
  ["recruitee", /recruitee\.com/i],
  ["teamtailor", /teamtailor\.com/i],
  ["bamboohr", /bamboohr\.com\/careers|bamboohr\.com\/jobs/i],
  ["jobvite", /jobvite\.com/i],
  ["eightfold", /eightfold\.ai/i],
  ["phenom", /phenompeople\.com|cdn\.phenompeople/i],
  ["instahyre", /instahyre\.com/i],
  ["cutshort", /cutshort\.io/i],
  ["wellfound", /wellfound\.com|angel\.co/i],
];

export function detectPlatformLabel(urlOrHtml: string): string | null {
  for (const [name, re] of PLATFORMS) if (re.test(urlOrHtml)) return name;
  return null;
}

/** Same-site links that look like a careers or jobs page, best first. */
export function findCareerLinks(html: string, baseUrl: string): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const root = registrableDomain(base.hostname);
  const out: { url: string; rank: number }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let u: URL;
    try {
      u = new URL(m[1]!, base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol)) continue;
    const text = m[2]!.replace(/<[^>]+>/g, " ").toLowerCase();
    const path = u.pathname.toLowerCase();
    // Only follow links on the same site: a careers link elsewhere could be anyone's page.
    const sameSite = u.hostname === root || u.hostname.endsWith(`.${root}`);
    if (!sameSite) continue;
    const hit = /\b(careers?|jobs?|join us|work with us|open (?:roles|positions)|we'?re hiring)\b/.test(text) || /\/(careers?|jobs?|join-us|openings)\b/.test(path);
    if (!hit) continue;
    const rank = (/\/(careers?|jobs?)\b/.test(path) ? 0 : 1);
    if (u.toString() !== base.toString()) out.push({ url: u.toString(), rank });
  }
  return [...new Map(out.sort((a, b) => a.rank - b.rank).map((o) => [o.url, o])).keys()].slice(0, 5);
}

/** acme.co.in → acme.co.in, jobs.acme.com → acme.com. Handles the common two-part Indian suffixes. */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  const twoPart = parts.length >= 3 && /^(co|ac|org|gov|net|edu|res|gen|firm|ind)$/.test(parts[parts.length - 2]!) && parts[parts.length - 1]!.length === 2;
  return parts.slice(twoPart ? -3 : -2).join(".");
}
