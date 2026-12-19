import type { JobLocation } from "./schemas.js";

/** Indian tech-hiring cities: canonical name → spellings seen in job posts. */
export const INDIA_CITIES: Record<string, string[]> = {
  Bengaluru: ["bengaluru", "bangalore", "blr"],
  Hyderabad: ["hyderabad", "secunderabad", "hyd"],
  Pune: ["pune"],
  Chennai: ["chennai", "madras"],
  Mumbai: ["mumbai", "bombay", "navi mumbai", "thane"],
  "Delhi NCR": ["delhi", "new delhi", "ncr", "delhi ncr", "gurugram", "gurgaon", "noida", "greater noida", "faridabad", "ghaziabad"],
  Kolkata: ["kolkata", "calcutta"],
  Ahmedabad: ["ahmedabad", "gandhinagar", "gift city"],
  Kochi: ["kochi", "cochin"],
  Thiruvananthapuram: ["thiruvananthapuram", "trivandrum", "technopark"],
  Coimbatore: ["coimbatore"],
  Jaipur: ["jaipur"],
  Indore: ["indore"],
  Chandigarh: ["chandigarh", "mohali", "panchkula"],
  Mysuru: ["mysuru", "mysore"],
  Bhubaneswar: ["bhubaneswar"],
  Nagpur: ["nagpur"],
  Lucknow: ["lucknow"],
  Vizag: ["visakhapatnam", "vizag"],
  Vadodara: ["vadodara", "baroda"],
  Surat: ["surat"],
  Goa: ["goa", "panaji"],
};

const cityIndex: [RegExp, string][] = Object.entries(INDIA_CITIES).flatMap(([canon, names]) =>
  names.map((n) => [new RegExp(`(^|[^a-z])${n.replace(/\s+/g, "\\s+")}([^a-z]|$)`, "i"), canon] as [RegExp, string]),
);

const INDIA_RE =
  /(^|[^a-z])(india|indian|ind|karnataka|maharashtra|tamil nadu|telangana|andhra pradesh|kerala|gujarat|rajasthan|uttar pradesh|haryana|punjab|west bengal|odisha|madhya pradesh|bihar|assam|jharkhand|uttarakhand|chhattisgarh|mangalore|mangaluru|trichy|tiruchirappalli|vellore|madurai|nashik|aurangabad|bhopal|patna|ranchi|dehradun|guwahati|raipur|warangal|vijayawada|hubli|belgaum|belagavi|manipal|kanpur|varanasi|agra|meerut|ludhiana|amritsar|jodhpur|udaipur|rajkot|nagercoil|salem|tirupati|kakinada)([^a-z]|$)/i;
const REMOTE_RE = /(^|[^a-z])(remote|work from home|wfh|anywhere)([^a-z]|$)/i;
const HYBRID_RE = /(^|[^a-z])hybrid([^a-z]|$)/i;
const FOREIGN_RE =
  /(^|[^a-z])(united states|usa|u\.s\.|us only|us-based|canada|united kingdom|uk only|london|europe|emea|germany|berlin|singapore|australia|new york|san francisco|seattle|toronto)([^a-z]|$)/i;
/** Words that can sit next to "remote" in a location field without naming a place. */
const NOT_A_PLACE_RE =
  /(^|[^a-z])(remote|remotely|work|working|from|home|wfh|anywhere|worldwide|global|globally|international|world|asia|fully|full|part|time|only|first|friendly|eligible|optional|flexible|hybrid|virtual|distributed|telecommute|office|onsite|site|based|position|role|job|location|locations|multiple|various|any|all|and|the|or|in|home-based|contract|internship|intern|permanent|temporary|team|employee|employees|company)(?=[^a-z]|$)/gi;
/** Does anything in this location text, other than words like "remote" or "global", name a place? */
const namesAPlace = (part: string) => /[a-z]{3}/i.test(part.replace(NOT_A_PLACE_RE, " "));
const WORK_AUTH_RE =
  /(authori[sz]ed to work in the (us|u\.s\.|united states|uk|eu)|us work authori[sz]ation|must reside in the (us|united states)|green card|us citizen)/i;

/**
 * Parse an ATS location string like "Bangalore, India / Remote" into structured locations.
 * In a location field, a place that isn't Indian or remote ("Tokyo, Japan") is treated as foreign.
 * For free text (a JD body), pass `{ unknownIsForeign: false }` so ordinary words are ignored.
 */
export function parseLocations(text: string | null | undefined, opts: { unknownIsForeign?: boolean } = {}): JobLocation[] {
  const unknownIsForeign = opts.unknownIsForeign ?? true;
  if (!text) return [];
  const parts = text.split(/[/|;•]|\bor\b/i).map((s) => s.trim()).filter(Boolean);
  const out: JobLocation[] = [];
  for (const part of parts.length ? parts : [text]) {
    const remote = REMOTE_RE.test(part);
    const city = cityIndex.find(([re]) => re.test(part))?.[1] ?? null;
    let country: string | null = null;
    if (city || INDIA_RE.test(part)) country = "India";
    // Uppercase country codes are checked case-sensitively so "join us" isn't read as "US".
    else if (FOREIGN_RE.test(part) || /\b(US|UK|EU|USA|APAC|LATAM)\b/.test(part)) country = "Other";
    if (!city && !country && !remote) {
      if (!unknownIsForeign || !namesAPlace(part)) continue;
      country = "Other";
    }
    // "CO-Colombia-Remote" is remote within a place we don't know, not remote from anywhere.
    if (remote && !country && unknownIsForeign && namesAPlace(part)) country = "Other";
    out.push({ city, country, remote });
  }
  // De-duplicate identical entries.
  const seen = new Set<string>();
  return out.filter((l) => {
    const k = `${l.city}|${l.country}|${l.remote}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function modeFromText(text: string): "onsite" | "hybrid" | "remote" | "unknown" {
  if (HYBRID_RE.test(text)) return "hybrid";
  if (REMOTE_RE.test(text)) return "remote";
  if (/(on-?site|in-?office|work from office|wfo)/i.test(text)) return "onsite";
  return "unknown";
}

export function requiresForeignWorkAuth(text: string): boolean {
  return WORK_AUTH_RE.test(text);
}

/**
 * Is this job open to someone in India? Yes for an Indian city or "India". A bare "Remote" counts
 * only when no foreign place is listed: "San Francisco / Remote" usually means remote within the US.
 */
export function isIndiaEligible(locations: JobLocation[], foreignAuth: boolean): boolean {
  if (foreignAuth) return false;
  if (locations.some((l) => l.country === "India")) return true;
  if (locations.some((l) => l.country === "Other")) return false;
  return locations.some((l) => l.remote && l.country === null);
}
