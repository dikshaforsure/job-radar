import { roleKeys } from "./learning.js";
import { INDIA_CITIES } from "./location.js";

/**
 * Pure rules for the company directory (the curated list of Indian hiring companies) and for which
 * sites the app may read. Kept here so the API, worker and tests share one definition.
 */

// ---------------------------------------------------------------- sites we never read

/**
 * Job boards and social sites whose terms forbid automated reading. Links to them can be shown and
 * opened by the user; the app never fetches them. Matched on the registrable host and its subdomains.
 */
/** Never read, any page: the project's hard rule (CLAUDE.md). */
const NEVER_READ: [string, string][] = [
  ["linkedin.com", "LinkedIn"],
  ["lnkd.in", "LinkedIn"],
  ["naukri.com", "Naukri"],
  ["indeed.com", "Indeed"],
  ["indeed.co.in", "Indeed"],
  ["whatsapp.com", "WhatsApp"],
  ["wa.me", "WhatsApp"],
];
/** Other job boards: their listings are off limits, but their own /careers page is a company page like any other. */
const BLOCKED_HOSTS: [string, string][] = [
  ["glassdoor.com", "Glassdoor"],
  ["glassdoor.co.in", "Glassdoor"],
  ["ambitionbox.com", "AmbitionBox"],
  ["foundit.in", "foundit"],
  ["monsterindia.com", "foundit"],
  ["shine.com", "Shine"],
  ["timesjobs.com", "TimesJobs"],
  ["apna.co", "apna"],
  ["internshala.com", "Internshala"],
  ["wellfound.com", "Wellfound"],
  ["angel.co", "Wellfound"],
];
/** Directory listings rather than a company's own careers page. */
const LISTING_PATHS: [RegExp, string][] = [[/^(www\.)?ycombinator\.com$/i, "Y Combinator's directory"]];

export interface SiteBlock {
  site: string;
  reason: string;
}

export function blockedSite(rawUrl: string): SiteBlock | null {
  // No URL global here (the package has no DOM or Node types): read host and path with a regex.
  const m = /^https?:\/\/(?:[^@/?#]*@)?([^/?#:]+)(?::\d+)?([^?#]*)/i.exec(rawUrl.trim());
  if (!m) return null;
  const host = m[1]!.toLowerCase().replace(/\.$/, "");
  const path = m[2] || "/";
  const on = (h: string) => host === h || host.endsWith(`.${h}`);
  for (const [h, site] of NEVER_READ) if (on(h)) return { site, reason: `${site} doesn't allow automated reading. Open the link yourself; Job Radar won't fetch it.` };
  const ownCareers = /^\/careers(\/|$)/i.test(path);
  for (const [h, site] of BLOCKED_HOSTS) {
    if (ownCareers) break;
    if (on(h)) return { site, reason: `${site} doesn't allow automated reading. Open the link yourself; Job Radar won't fetch it.` };
  }
  for (const [re, site] of LISTING_PATHS) {
    if (re.test(host)) return { site, reason: `That's a listing on ${site}, not the company's own careers page.` };
  }
  return null;
}

// ---------------------------------------------------------------- directory fields

export type EmployerType = "it_services" | "gcc_mnc" | "big_tech" | "public_enterprise" | "unicorn" | "growth_startup" | "early_startup" | "other";

export const EMPLOYER_TYPE_LABEL: Record<EmployerType, string> = {
  it_services: "IT services",
  gcc_mnc: "GCC / MNC",
  big_tech: "Global product",
  public_enterprise: "Listed company",
  unicorn: "Unicorn",
  growth_startup: "Growth startup",
  early_startup: "Early startup",
  other: "Other",
};

/** Group the free-text "employer type / stage" (393 variants in the source sheet) into a few buckets. */
export function employerType(category: string | null | undefined, sector?: string | null): EmployerType {
  const c = (category ?? "").toLowerCase();
  if (!c) return sector && /it services|consulting/i.test(sector) ? "it_services" : "other";
  if (/it services|consulting|big 4/.test(c)) return "it_services";
  if (/\bgcc\b|\bmnc\b|capability cent/.test(c)) return "gcc_mnc";
  if (/global tech|global product|big tech/.test(c)) return "big_tech";
  if (/public|listed|nse|bse|\bipo\b|enterprise|\bjv\b|psu/.test(c)) return "public_enterprise";
  if (/unicorn|series [d-z]\b|series [d-z]\d/.test(c)) return "unicorn";
  if (/series c|growth|scaleup|profitable/.test(c)) return "growth_startup";
  if (/seed|pre-series|series a|series b|yc |bootstrapped|startup|emerging/.test(c)) return "early_startup";
  return "other";
}

/** Canonical Indian cities in a list of free-text hubs; "Pan-India" means many, remote is flagged. */
export function directoryCities(hubs: string[]): { cities: string[]; panIndia: boolean; remote: boolean; global: boolean } {
  const cities = new Set<string>();
  let panIndia = false;
  let remote = false;
  let global = false;
  for (const raw of hubs) {
    const h = raw.toLowerCase();
    if (/pan[- ]?india/.test(h)) panIndia = true;
    if (/remote|anywhere|wfh/.test(h)) remote = true;
    if (/global/.test(h)) global = true;
    for (const [canon, names] of Object.entries(INDIA_CITIES)) if (names.some((n) => new RegExp(`(^|[^a-z])${n}([^a-z]|$)`).test(h))) cities.add(canon);
  }
  return { cities: [...cities], panIndia, remote, global };
}

/** The app's role keys ("backend", "data", …) from role hints like "SWE (Java/React)" or "SDE-1/2". */
export function directoryRoles(hints: string[]): string[] {
  const out = new Set<string>();
  for (const h of hints) {
    for (const k of roleKeys(h)) out.add(k);
    if (/\b(swe|sde|software|developer|engineer|java|python|golang|\bgo\b)/i.test(h)) out.add("software");
    if (/java|spring|node|golang|\bgo\b/i.test(h)) out.add("backend");
    if (/react|angular|frontend/i.test(h)) out.add("frontend");
    if (/cyber|infosec|grc/i.test(h)) out.add("security");
    if (/embedded|firmware|vlsi|iot|hardware/i.test(h)) out.add("embedded");
  }
  return [...out].sort();
}

/**
 * How often to read a company's board, in minutes, from its hiring volume. Big hirers change daily;
 * a startup with six openings doesn't need hourly checks. Floor 30 min, ceiling 6 h.
 */
export function pollMinutesFor(jobVolume: number | null | undefined): number {
  if (jobVolume == null) return 180;
  if (jobVolume >= 1000) return 30;
  if (jobVolume >= 300) return 60;
  if (jobVolume >= 100) return 120;
  if (jobVolume >= 30) return 240;
  return 360;
}

/** Text from the source sheet had U+FFFD where an en dash was; restore it and tidy spaces. */
export const cleanText = (s: string | null | undefined) => (s == null ? null : s.replace(/�/g, "–").replace(/\s+/g, " ").trim() || null);

/** ATS named in free text such as "Direct Portal (Greenhouse)". */
export function atsHint(text: string | null | undefined): "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "workday" | "keka" | null {
  const t = (text ?? "").toLowerCase();
  for (const a of ["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "workday", "keka"] as const) if (t.includes(a)) return a;
  return null;
}

/** Board tokens worth trying for a company name on a public ATS: "Hugging Face" → huggingface, hugging-face. */
export function boardTokenGuesses(name: string, careersHost?: string | null): string[] {
  const base = name
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/&/g, "and")
    .replace(/\b(inc|ltd|limited|pvt|private|technologies|technology|labs|india|software|solutions)\b\.?/g, "")
    .trim();
  const words = base.split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set<string>([words.join(""), words.join("-")]);
  const host = careersHost?.toLowerCase().replace(/^(www|careers|jobs)\./, "").split(".")[0];
  if (host && host.length > 2) out.add(host);
  return [...out].filter((t) => t.length >= 2).slice(0, 3);
}

/**
 * Ranking signal from the directory: a company known to hire early-career people gets a small, named
 * boost; one that hires mainly mid-level gets a small penalty (its "entry" roles are rarer and more
 * contested). Never large enough to outrank a better skill match.
 */
export function directoryBoost(entry: { hiresFreshers: boolean | null } | null | undefined): { points: number; reason: string | null } {
  if (!entry || entry.hiresFreshers == null) return { points: 0, reason: null };
  return entry.hiresFreshers ? { points: 3, reason: "Hires freshers regularly" } : { points: -3, reason: null };
}

export interface DirectoryEntryLite {
  roles: string[];
  cities: string[];
  panIndia: boolean;
  remote: boolean;
  hiresFreshers: boolean | null;
  jobVolume: number | null;
}
export interface DirectoryPrefs {
  /** Free-text preferred roles from the profile ("Backend Developer", "Data Analyst"). */
  roles: string[];
  /** Preferred cities, any spelling. */
  locations: string[];
  remoteOk: boolean;
  /** Experience in months: freshers get early-career employers first. */
  experienceMonths: number;
}

/**
 * How well a directory company fits one student, with the reasons shown on the suggestion card.
 * Companies with no role or place in common score 0 and aren't suggested.
 */
export function directoryMatch(e: DirectoryEntryLite, p: DirectoryPrefs): { score: number; reasons: string[] } {
  const wantRoles = new Set(p.roles.flatMap((r) => [...roleKeys(r), ...(/(software|sde|swe|developer|engineer)/i.test(r) ? ["software"] : [])]));
  const wantCities = directoryCities(p.locations).cities;
  const roleHits = e.roles.filter((r) => wantRoles.has(r));
  const cityHits = e.cities.filter((c) => wantCities.includes(c));
  const reasons: string[] = [];
  let score = 0;
  if (roleHits.length) {
    score += 3 + roleHits.length;
    const specific = roleHits.filter((r) => r !== "software");
    reasons.push(`Hires for ${specific.length ? specific.slice(0, 2).join(" and ") : "software engineering"}`);
  } else if (wantRoles.size) return { score: 0, reasons: [] };
  if (cityHits.length) {
    score += 3;
    reasons.push(`In ${cityHits.slice(0, 2).join(", ")}`);
  } else if (e.panIndia) {
    score += 2;
    reasons.push("Hires across India");
  } else if (e.remote && p.remoteOk) {
    score += 2;
    reasons.push("Remote-friendly");
  } else if (wantCities.length) return { score: 0, reasons: [] };
  if (e.hiresFreshers && p.experienceMonths < 24) {
    score += 2;
    reasons.push("Hires freshers");
  } else if (e.hiresFreshers === false && p.experienceMonths < 24) score -= 2;
  if (e.jobVolume) score += Math.min(3, Math.log10(e.jobVolume));
  return { score: Math.round(score * 10) / 10, reasons };
}
