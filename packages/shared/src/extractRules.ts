import { emptyJobStructured, type JobStructured, type Level } from "./schemas.js";
import { findSkillsInText } from "./skills.js";
import { modeFromText, parseLocations, requiresForeignWorkAuth } from "./location.js";

export interface JobInput {
  title: string;
  locationText?: string | null;
  descriptionText: string;
  /** ISO date the job was first seen; used to sanity-check batch years. */
  seenAt?: string;
}

const YEAR = "(20[1-3]\\d)";

/** "2025 batch", "2025/2026 passouts", "graduating in 2026", "batch of 2025 & 2026", "2024-2026 graduates". */
export function extractBatches(text: string): number[] | null {
  const years = new Set<number>();
  const ctx =
    /(batch|pass(?:ed|ing)?[\s-]?outs?|pass(?:ing)?\s+year|graduat\w*|graduation|year of passing|yop|class of)/i;
  const sentences = text.split(/(?<=[.!?\n])\s+/);
  for (const s of sentences) {
    if (!ctx.test(s)) continue;
    // Ranges like 2024-2026 / 2024 to 2026
    for (const m of s.matchAll(new RegExp(`${YEAR}\\s*(?:-|–|to)\\s*${YEAR}`, "g"))) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (b >= a && b - a <= 4) for (let y = a; y <= b; y++) years.add(y);
    }
    for (const m of s.matchAll(new RegExp(YEAR, "g"))) years.add(Number(m[1]));
  }
  return years.size ? [...years].sort() : null;
}

/** "0-2 years", "0 to 1 yrs", "1+ years", "freshers", "up to 2 years". */
export function extractExperience(text: string): { min: number; max: number | null } | null {
  const range = text.match(/(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const upTo = text.match(/up\s*to\s*(\d{1,2})\s*(?:years?|yrs?)/i);
  if (upTo) return { min: 0, max: Number(upTo[1]) };
  const plus = text.match(/(\d{1,2})\s*\+\s*(?:years?|yrs?)/i) ?? text.match(/(?:minimum|min\.?|at least)\s*(\d{1,2})\s*(?:years?|yrs?)/i);
  if (plus) return { min: Number(plus[1]), max: null };
  const plain = text.match(/(\d{1,2})\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+|relevant\s+|work\s+|industry\s+)?experience/i);
  if (plain) return { min: Number(plain[1]), max: null };
  if (/\bfreshers?\b|\bno experience (?:required|needed)\b/i.test(text)) return { min: 0, max: 0 };
  return null;
}

export function extractCgpa(text: string): JobStructured["minCgpa"] {
  const cg = text.match(/(?:cgpa|cpi|gpa)[^0-9]{0,25}(\d(?:\.\d{1,2})?)\s*(?:\/\s*(10|4))?/i)
    ?? text.match(/(\d(?:\.\d{1,2})?)\s*(?:\/\s*(10|4))?\s*(?:cgpa|cpi|gpa)/i);
  if (cg) {
    const value = Number(cg[1]);
    const scale = cg[2] === "4" || value <= 4 && /\/\s*4/.test(cg[0]) ? 4 : 10;
    if (value > 0 && value <= scale) return { value, scale };
  }
  const pct = text.match(/(\d{2})\s*%\s*(?:or above|and above|aggregate|throughout|marks)?/i);
  if (pct && /(aggregate|marks|percentage|throughout|academics|10th|12th|graduation)/i.test(text.slice(Math.max(0, (pct.index ?? 0) - 60), (pct.index ?? 0) + 60))) {
    const value = Number(pct[1]);
    if (value >= 40 && value <= 95) return { value, scale: 100 };
  }
  return null;
}

export function extractBacklogs(text: string): number | null {
  if (/no\s+(?:active\s+|standing\s+|current\s+)?backlogs?/i.test(text)) return 0;
  const m = text.match(/(?:max(?:imum)?|up\s*to|not more than)\s*(\d)\s*(?:active\s+)?backlogs?/i);
  return m ? Number(m[1]) : null;
}

// Short codes (BE, IT, CS, EE…) are ordinary English words in lower case ("it", "be"), so each
// entry pairs a case-sensitive pattern for codes with a case-insensitive one for full names.
// Everything is read from education sentences only, never the whole JD.
type Rule = [RegExp[], string];

// "B.E." needs its dots, or must sit next to B.Tech ("B.Tech/BE", "BE / B.Tech"): a bare "BE" is
// usually the verb in an all-caps heading ("YOU MIGHT BE A GOOD FIT").
const BE_CODE = /\bB\.\s?E\b\.?|\bB\.?\s?Tech\s*\/\s*BE\b|\bBE\s*\/\s*B\.?\s?Tech\b/;
const ME_CODE = /\bM\.\s?E\b\.?|\bM\.?\s?Tech\s*\/\s*ME\b|\bME\s*\/\s*M\.?\s?Tech\b/;

const DEGREES: Rule[] = [
  [[BE_CODE, /\bb\.?\s?tech\b|bachelor'?s? of (?:technology|engineering)/i], "B.Tech/B.E."],
  [[ME_CODE, /\bm\.?\s?tech\b|master'?s? of (?:technology|engineering)/i], "M.Tech/M.E."],
  [[/\bMCA\b/, /master of computer applications/i], "MCA"],
  [[/\bBCA\b/, /bachelor of computer applications/i], "BCA"],
  [[/\bB\.?\s?Sc\b/, /bachelor of science/i], "B.Sc"],
  [[/\bM\.?\s?Sc\b/, /master of science/i], "M.Sc"],
  [[/\bdual degree\b|integrated m\.?tech/i], "Dual Degree"],
];

const BRANCHES: Rule[] = [
  [[/\b(?:CSE|CS)\b/, /computer science|computer engineering/i], "CSE"],
  [[/\bIT\b/, /information technology/i], "IT"],
  [[/\bECE\b/, /electronics(?: and| &)? communication/i], "ECE"],
  [[/\bEEE\b/, /electrical(?: and| &)? electronics/i], "EEE"],
  [[/\bEE\b/, /electrical engineering/i], "EE"],
  [[/\bMECH\b/, /\bmechanical\b/i], "ME"],
  [[/\bcivil engineering\b/i], "CE"],
  [[/\bAI\s*(?:&|and)\s*(?:ML|DS)\b/, /artificial intelligence (?:and|&) (?:machine learning|data science)/i], "AI/DS"],
];

const EDU_CUE = /\b(degree|graduat(?:e|ion)|b\.?\s?tech|m\.?\s?tech|bachelor|master'?s|qualification|branch(?:es)?|stream|discipline|cgpa|engineering background)/i;
const EDU_CODE_CUE = new RegExp(`${BE_CODE.source}|\\b(?:BCA|MCA|B\\.?Sc|M\\.?Sc)\\b`);

/** Sentences or bullet lines that talk about education. */
export function educationSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0 && x.length < 400 && (EDU_CUE.test(x) || EDU_CODE_CUE.test(x)));
}

function matchAll(table: Rule[], text: string): string[] | null {
  const hits = table.filter(([res]) => res.some((re) => re.test(text))).map(([, v]) => v);
  return hits.length ? [...new Set(hits)] : null;
}

export function extractDegrees(text: string): string[] | null {
  return matchAll(DEGREES, educationSentences(text).join("\n"));
}

/**
 * Branch rules only when education sentences name branches without "or related field" /
 * "or equivalent", which signal a preference rather than a hard rule.
 */
export function extractBranches(text: string): string[] | null {
  const strict = educationSentences(text).filter((x) => !/related (?:field|discipline|stream)|or equivalent|or similar|any (?:branch|stream|discipline)/i.test(x));
  return matchAll(BRANCHES, strict.join("\n"));
}

/** "₹6-8 LPA", "CTC: 12 LPA", "stipend of ₹25,000/month", "25k per month". */
export function extractPay(text: string): JobStructured["pay"] {
  const pay: JobStructured["pay"] = { stipendMonthlyInr: null, ctcLpaMin: null, ctcLpaMax: null };
  const lpa = text.match(/(\d{1,2}(?:\.\d)?)\s*(?:-|–|to)\s*(\d{1,2}(?:\.\d)?)\s*(?:lpa|l\.p\.a|lakhs?(?: per annum)?)/i);
  if (lpa) {
    pay.ctcLpaMin = Number(lpa[1]);
    pay.ctcLpaMax = Number(lpa[2]);
  } else {
    const one = text.match(/(\d{1,2}(?:\.\d{1,2})?)\s*(?:lpa|l\.p\.a|lakhs? per annum)/i);
    if (one) pay.ctcLpaMin = pay.ctcLpaMax = Number(one[1]);
  }
  const stipend = text.match(/stipend[^0-9₹]{0,30}(?:₹|rs\.?|inr)?\s*([\d,]{2,7})(\s*k)?/i)
    ?? text.match(/(?:₹|rs\.?|inr)\s*([\d,]{4,7})(\s*k)?\s*(?:\/|per)\s*(?:month|mo)\b/i);
  if (stipend) {
    let v = Number(stipend[1]!.replace(/,/g, ""));
    if (stipend[2]) v *= 1000;
    if (v >= 1000 && v <= 500000) pay.stipendMonthlyInr = v;
  }
  return pay;
}

export function classifyLevel(title: string, text: string, exp: JobStructured["experienceYears"]): Level {
  const t = title.toLowerCase();
  if (/\b(intern|internship|trainee|apprentice)\b/.test(t)) return "intern";
  if (/\b(senior|sr\.?|staff|principal|lead|manager|head|director|architect|vp)\b/.test(t)) return "not_fresher";
  if (/\b(iii|iv|3|4)\b/.test(t) && /(engineer|developer|sde)/.test(t)) return "not_fresher";
  // A stated minimum of 3+ years beats any "associate"/"junior" wording in the title.
  if (exp && exp.min >= 3) return "not_fresher";
  // "SDE II" / "Engineer 2" in India usually means 2-5 years; count it as junior only when the JD says 0-1 years.
  if (/\b(ii|2)\b/.test(t) && /(engineer|developer|sde|analyst|scientist)/.test(t)) return exp && exp.min <= 1 ? "junior" : "not_fresher";
  if (/\b(new grad|graduate|fresher|entry[- ]level|campus|university|associate|junior|jr\.?|sde[- ]?(i|1)\b|engineer[- ](i|1)\b)/.test(t)) return "new_grad";
  if (exp) {
    if (exp.min >= 3) return "not_fresher";
    if (exp.min === 0 && (exp.max ?? 0) <= 1) return "new_grad";
    if (exp.min <= 2) return "junior";
  }
  if (/\b(freshers?|new grads?|recent graduates?|20[2-3]\d (?:batch|graduates|pass ?outs))\b/i.test(text)) return "new_grad";
  return "unknown";
}

/** Split JD text into "required" and "preferred" parts using common section headings. */
function splitSections(text: string): { required: string; preferred: string } {
  const prefIdx = text.search(/(nice to have|good to have|preferred qualifications|bonus points|plus if you|preferred skills|desired skills)/i);
  if (prefIdx < 0) return { required: text, preferred: "" };
  return { required: text.slice(0, prefIdx), preferred: text.slice(prefIdx) };
}

/**
 * Rule-based extraction. Runs first on every job; AI extraction (when available) fills gaps and
 * the two are merged, with rules winning on numbers they matched exactly.
 */
export function extractJobRules(input: JobInput): JobStructured {
  const text = `${input.title}\n${input.descriptionText}`;
  const out = emptyJobStructured();
  out.batches = extractBatches(text);
  out.experienceYears = extractExperience(text);
  out.minCgpa = extractCgpa(text);
  out.maxActiveBacklogs = extractBacklogs(text);
  out.degrees = extractDegrees(text);
  out.branches = extractBranches(input.descriptionText);
  out.pay = extractPay(text);
  out.level = classifyLevel(input.title, text, out.experienceYears);
  const { required, preferred } = splitSections(input.descriptionText);
  out.mustHaveSkills = findSkillsInText(`${input.title}\n${required}`);
  out.niceToHaveSkills = findSkillsInText(preferred).filter((s) => !out.mustHaveSkills.includes(s));
  out.locations = parseLocations(input.locationText ?? "");
  if (!out.locations.length) out.locations = parseLocations(input.descriptionText.slice(0, 600), { unknownIsForeign: false });
  out.mode = modeFromText(`${input.locationText ?? ""}\n${input.descriptionText.slice(0, 1500)}`);
  if (out.mode === "unknown" && out.locations.some((l) => l.remote)) out.mode = "remote";
  out.jobType = out.level === "intern" ? "internship" : /\bintern(ship)?\b/i.test(input.title) ? "internship" : "full_time";
  out.requiresForeignWorkAuth = requiresForeignWorkAuth(text);
  out.ambiguities = findAmbiguities(text, out);
  return out;
}

export function findAmbiguities(text: string, s: JobStructured): string[] {
  const notes: string[] = [];
  if (/\bfreshers?\b/i.test(text) && !s.batches) notes.push("Says \"freshers\" but doesn't name the graduation batch years.");
  if (/\bfreshers?\b/i.test(text) && s.experienceYears && s.experienceYears.min >= 1)
    notes.push(`Says "freshers" but also asks for ${s.experienceYears.min}+ years of experience.`);
  if (s.level === "intern" && s.pay.stipendMonthlyInr === null) notes.push("Internship stipend isn't stated.");
  if (s.level !== "intern" && s.pay.ctcLpaMin === null) notes.push("Salary/CTC isn't stated.");
  if (s.mustHaveSkills.length > 12) notes.push(`Lists ${s.mustHaveSkills.length} required skills; probably not all are truly mandatory.`);
  if (s.mode === "remote" && s.requiresForeignWorkAuth) notes.push("Listed as remote but needs foreign work authorization.");
  return notes;
}
