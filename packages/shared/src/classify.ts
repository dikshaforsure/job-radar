import type { JobStructured } from "./schemas.js";
import { normalizeSkill } from "./skills.js";

const TECH_TITLE =
  /\b(software|engineer(ing)?|developer|sde|programmer|full[- ]?stack|front[- ]?end|back[- ]?end|web|mobile|android|ios|devops|sre|site reliability|cloud|data (scientist|engineer|analyst)|analytics engineer|machine learning|\bml\b|\bai\b|deep learning|llm|qa|test|automation|security|infrastructure|platform|embedded|firmware|it support|technical support|support engineer|solutions engineer|database|dba|network)/i;
const NON_TECH_TITLE =
  /\b(sales|account (executive|manager|development)|business development|marketing|recruit|talent|hr\b|human resources|finance|accountant|legal|counsel|customer success|field|facilitator|team leader|collections|operations executive|content writer|copywriter|designer|graphic|billing|specialist|freelance|audiobook|voice|annotator|linguist)/i;

/** Rough tech-role filter for the feed. Engineering-flavoured titles win over business words. */
export function isTechRole(title: string, department?: string | null): boolean {
  if (NON_TECH_TITLE.test(title) && !/\b(engineer|developer|sde|software)\b/i.test(title)) return false;
  if (TECH_TITLE.test(title)) return !/\b(sales engineer|account engineer)\b/i.test(title) || /software/i.test(title);
  if (NON_TECH_TITLE.test(title)) return false;
  return !!department && /engineering|technology|tech|product development|data/i.test(department);
}

export function isEntryLevel(s: JobStructured): boolean {
  return s.level === "intern" || s.level === "new_grad" || s.level === "junior" || s.level === "unknown";
}

type AiFields = {
  level: JobStructured["level"];
  batches: number[] | null;
  experienceMin: number | null;
  experienceMax: number | null;
  degrees: string[] | null;
  branches: string[] | null;
  minCgpa: number | null;
  minCgpaScale: number | null;
  maxActiveBacklogs: number | null;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  stipendMonthlyInr: number | null;
  ctcLpaMin: number | null;
  ctcLpaMax: number | null;
  requiresForeignWorkAuth: boolean;
  deadline: string | null;
  ambiguities: string[];
};

const uniq = (xs: string[]) => [...new Set(xs.map(normalizeSkill))];

/**
 * Merge rule-based and AI extraction. Rules win where they matched something exact (numbers,
 * years); AI fills what rules couldn't see. Locations and mode always come from rules/ATS data.
 */
export function mergeStructured(rules: JobStructured, ai: AiFields): JobStructured {
  const scale = ai.minCgpaScale === 4 || ai.minCgpaScale === 100 ? ai.minCgpaScale : 10;
  const aiCgpa = ai.minCgpa != null && ai.minCgpa > 0 && ai.minCgpa <= scale ? { value: ai.minCgpa, scale: scale as 4 | 10 | 100 } : null;
  const must = uniq([...rules.mustHaveSkills, ...ai.mustHaveSkills]);
  return {
    ...rules,
    level: rules.level === "unknown" || (rules.level === "new_grad" && ai.level === "not_fresher") ? ai.level : rules.level,
    batches: rules.batches ?? (ai.batches?.length ? ai.batches : null),
    experienceYears: rules.experienceYears ?? (ai.experienceMin != null ? { min: ai.experienceMin, max: ai.experienceMax } : null),
    degrees: rules.degrees ?? (ai.degrees?.length ? ai.degrees : null),
    branches: rules.branches ?? (ai.branches?.length ? ai.branches : null),
    minCgpa: rules.minCgpa ?? aiCgpa,
    maxActiveBacklogs: rules.maxActiveBacklogs ?? ai.maxActiveBacklogs,
    mustHaveSkills: must,
    niceToHaveSkills: uniq([...rules.niceToHaveSkills, ...ai.niceToHaveSkills]).filter((s) => !must.includes(s)),
    pay: {
      stipendMonthlyInr: rules.pay.stipendMonthlyInr ?? ai.stipendMonthlyInr,
      ctcLpaMin: rules.pay.ctcLpaMin ?? ai.ctcLpaMin,
      ctcLpaMax: rules.pay.ctcLpaMax ?? ai.ctcLpaMax,
    },
    requiresForeignWorkAuth: rules.requiresForeignWorkAuth || ai.requiresForeignWorkAuth,
    deadline: rules.deadline ?? ai.deadline,
    ambiguities: [...new Set([...rules.ambiguities, ...ai.ambiguities])].slice(0, 6),
  };
}

/** Brands whose board slug or board title doesn't title-case into the real name. */
const KNOWN_NAMES: Record<string, string> = {
  openai: "OpenAI",
  elevenlabs: "ElevenLabs",
  hevodata: "Hevo Data",
  cred: "CRED",
  fampay: "FamPay",
  pocketfm: "Pocket FM",
  sarvam: "Sarvam AI",
  fi: "Fi Money",
  "careers at kkr": "KKR",
  "doordash usa": "DoorDash",
  "razorpay software private limited": "Razorpay",
  yugabytedb: "YugabyteDB",
  "observe.ai": "Observe.AI",
};

/** "rubrik job board" -> "Rubrik", "zeta" -> "Zeta". Keeps names that already look cased. */
export function prettyCompanyName(raw: string): string {
  const known = KNOWN_NAMES[raw.trim().toLowerCase()];
  if (known) return known;
  const cleaned = raw.replace(/\s*(job board|careers?( page)?|jobs)\s*$/i, "").trim() || raw;
  return cleaned === cleaned.toLowerCase() ? cleaned.replace(/(^|[\s-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase()) : cleaned;
}
