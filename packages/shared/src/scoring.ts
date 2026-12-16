import type { EvidenceLevel, JobStructured, Profile } from "./schemas.js";
import { normalizeSkill, relatedSkills } from "./skills.js";

export const EVIDENCE_WEIGHT: Record<EvidenceLevel, number> = { claimed: 0.5, project: 0.8, github: 1 };
const RELATED_CREDIT = 0.3;

export interface ScoreInput {
  title: string;
  structured: JobStructured;
  firstSeenAt: Date;
  companyName?: string;
}

export interface ScoreResult {
  score: number;
  bucket: "strong" | "stretch" | "weak";
  missingMustHave: string[];
  matchedMustHave: string[];
  reasons: string[];
  breakdown: Record<string, number>;
}

/** Best evidence the profile has for each canonical skill (project mentions count as project evidence). */
export function skillEvidenceMap(profile: Profile): Map<string, number> {
  const map = new Map<string, number>();
  const bump = (name: string, w: number) => {
    const k = normalizeSkill(name);
    map.set(k, Math.max(map.get(k) ?? 0, w));
  };
  for (const s of profile.skills) bump(s.name, EVIDENCE_WEIGHT[s.evidence]);
  for (const p of profile.projects) for (const s of p.skills) bump(s, EVIDENCE_WEIGHT.project);
  return map;
}

function coverage(skills: string[], have: Map<string, number>) {
  if (!skills.length) return { value: 0.5, matched: [] as string[], missing: [] as string[] };
  let total = 0;
  const matched: string[] = [];
  const missing: string[] = [];
  for (const raw of skills) {
    const s = normalizeSkill(raw);
    const direct = have.get(s);
    if (direct) {
      total += direct;
      matched.push(s);
      continue;
    }
    const rel = relatedSkills(s).some((r) => have.has(r));
    if (rel) total += RELATED_CREDIT;
    missing.push(s);
  }
  return { value: total / skills.length, matched, missing };
}

const ROLE_KEYWORDS: Record<string, RegExp> = {
  frontend: /front[- ]?end|ui engineer|react|web developer/i,
  backend: /back[- ]?end|server|api|platform/i,
  "full stack": /full[- ]?stack/i,
  "software engineer": /software|sde|developer|engineer/i,
  data: /data (analyst|engineer|scientist)|analytics|bi\b/i,
  "machine learning": /machine learning|\bml\b|\bai\b|deep learning|llm/i,
  mobile: /android|ios|mobile|flutter|react native/i,
  devops: /devops|sre|site reliability|cloud|infrastructure/i,
  qa: /\bqa\b|test|quality/i,
  security: /security|appsec/i,
};

function roleFit(title: string, roles: string[]): number {
  if (!roles.length) return 0.5;
  return roles.some((r) => {
    const re = ROLE_KEYWORDS[r.toLowerCase()];
    return re ? re.test(title) : title.toLowerCase().includes(r.toLowerCase());
  })
    ? 1
    : 0;
}

function locationFit(job: JobStructured, prefs: Profile["preferences"]): number {
  const modeOk = !prefs.modes.length || job.mode === "unknown" || prefs.modes.includes(job.mode);
  if (!prefs.locations.length) return modeOk ? 0.6 : 0.2;
  const wantsRemote = prefs.locations.some((l) => l.toLowerCase() === "remote");
  const cityHit = job.locations.some((l) => l.city && prefs.locations.includes(l.city));
  const remoteHit = wantsRemote && (job.mode === "remote" || job.locations.some((l) => l.remote));
  return (cityHit || remoteHit ? 1 : 0.1) * (modeOk ? 1 : 0.5);
}

function payFit(job: JobStructured, prefs: Profile["preferences"]): number {
  if (job.jobType === "internship" || job.level === "intern") {
    if (prefs.minStipendMonthly == null || job.pay.stipendMonthlyInr == null) return 0.5;
    return job.pay.stipendMonthlyInr >= prefs.minStipendMonthly ? 1 : 0;
  }
  const top = job.pay.ctcLpaMax ?? job.pay.ctcLpaMin;
  if (prefs.minCtcLpa == null || top == null) return 0.5;
  return top >= prefs.minCtcLpa ? 1 : 0;
}

function levelFit(job: JobStructured, prefs: Profile["preferences"]): number {
  if (job.level === "not_fresher") return 0;
  if (prefs.jobTypes.length && job.jobType !== "unknown" && !prefs.jobTypes.includes(job.jobType)) return 0.2;
  return job.level === "unknown" ? 0.5 : 1;
}

export function freshness(firstSeenAt: Date, now: Date): number {
  const hours = (now.getTime() - firstSeenAt.getTime()) / 36e5;
  if (hours < 24) return 1;
  if (hours < 72) return 0.7;
  if (hours < 24 * 7) return 0.4;
  return 0.1;
}

const WEIGHTS = { mustHave: 40, niceToHave: 10, role: 15, location: 10, pay: 10, level: 5, freshness: 10 } as const;

/** Explainable 0–100 match score. Not a chance of selection; only how well the job fits the profile. */
export function scoreJob(profile: Profile, job: ScoreInput, now: Date = new Date()): ScoreResult {
  const have = skillEvidenceMap(profile);
  const must = coverage(job.structured.mustHaveSkills, have);
  const nice = coverage(job.structured.niceToHaveSkills, have);
  const parts = {
    mustHave: must.value,
    niceToHave: nice.value,
    role: roleFit(job.title, profile.preferences.roles),
    location: locationFit(job.structured, profile.preferences),
    pay: payFit(job.structured, profile.preferences),
    level: levelFit(job.structured, profile.preferences),
    freshness: freshness(job.firstSeenAt, now),
  };
  const breakdown: Record<string, number> = {};
  let score = 0;
  for (const [k, w] of Object.entries(WEIGHTS)) {
    const pts = parts[k as keyof typeof parts] * w;
    breakdown[k] = Math.round(pts * 10) / 10;
    score += pts;
  }
  score = Math.round(score);

  const reasons: string[] = [];
  if (must.matched.length) reasons.push(`You have ${must.matched.slice(0, 3).join(", ")}${must.matched.length > 3 ? ` +${must.matched.length - 3} more` : ""} from the required skills`);
  if (parts.freshness === 1) reasons.push("Posted in the last 24 hours");
  if (parts.role === 1) reasons.push("Matches the roles you want");
  if (parts.location === 1) reasons.push(job.structured.mode === "remote" ? "Remote, as you prefer" : "In a location you prefer");
  if (parts.pay === 1) reasons.push("Pay meets your minimum");
  if (job.structured.level === "intern" || job.structured.level === "new_grad") reasons.push("Entry-level role");

  // Real JDs list 3-6 "required" technologies and nobody has all of them. Strong = at least 3/4 of
  // the list (at most a quarter missing); stretch = about a third, or related skills that cover it.
  // Evidence strength moves the score; the bucket counts which required skills you have at all.
  const total = must.matched.length + must.missing.length;
  const matchedShare = total ? must.matched.length / total : null;
  const allowedMissing = Math.max(1, Math.floor(total * 0.25));
  const bucket: ScoreResult["bucket"] =
    parts.level === 0
      ? "weak"
      : matchedShare === null
        ? score >= 60
          ? "strong"
          : score >= 45
            ? "stretch"
            : "weak"
        : matchedShare >= 0.75 && must.missing.length <= allowedMissing && score >= 55
          ? "strong"
          : (matchedShare >= 0.34 || must.value >= 0.35) && score >= 40
            ? "stretch"
            : "weak";

  return { score, bucket, missingMustHave: must.missing, matchedMustHave: must.matched, reasons: reasons.slice(0, 3), breakdown };
}
