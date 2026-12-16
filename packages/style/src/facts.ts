import { findSkillsInText, normalizeSkill, type Profile } from "@jobradar/shared";

/**
 * Fact-lock: generated text may only contain numbers, names and skills that exist in the user's
 * own data (or the job they're applying to). It is what stops a "tailored" resume from inventing
 * a 95% accuracy figure or a company the user never worked at.
 */
export interface FactSet {
  /** Lowercased words and numbers that appear in the source. */
  tokens: Set<string>;
  /** Canonical skills the user can claim. */
  skills: Set<string>;
}

export interface FactViolation {
  kind: "number" | "name" | "skill";
  value: string;
}

/** Words that may be capitalised in our own templates without being facts. */
const SAFE_CAPS = new Set([
  "i", "hi", "hello", "dear", "thanks", "thank", "regards", "best", "sincerely", "team", "hiring", "india", "github", "linkedin",
  "cgpa", "gpa", "b.tech", "m.tech", "btech", "mtech", "b.e", "m.e", "bca", "mca", "b.sc", "m.sc", "bsc", "msc", "cse", "it", "ece",
  "resume", "role", "project", "projects", "skills", "education", "summary", "portfolio", "email", "phone", "subject", "re",
  "could", "would", "please", "my", "the", "a", "an", "and", "if", "is", "this", "that", "it", "on", "in", "at", "for", "to", "of",
  "built", "used", "worked", "made", "applied", "since", "also", "with", "your", "you", "we", "our", "am", "can", "will", "do", "does",
  "batch", "student", "graduate", "engineer", "engineering", "computer", "science", "information", "technology", "electronics",
  "communication", "electrical", "mechanical", "civil", "bachelor", "master", "degree", "of", "immediately", "yes", "no",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "referral", "application", "follow", "quick",
]);

const tokenize = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9.+#%]+/)
    .map((t) => t.replace(/^[.]+|[.]+$/g, ""))
    .filter(Boolean);

export function factSetFrom(strings: (string | number | null | undefined)[], skills: string[] = []): FactSet {
  const tokens = new Set<string>();
  for (const s of strings)
    if (s != null)
      for (const t of tokenize(String(s))) {
        tokens.add(t);
        // "+91" and "8.4/10" should also vouch for the bare numbers inside them.
        for (const part of t.split(/[^a-z0-9.]+/)) if (part) tokens.add(part);
      }
  return { tokens, skills: new Set(skills.map(normalizeSkill)) };
}

export function factsFromProfile(p: Profile, extra: (string | null | undefined)[] = []): FactSet {
  const e = p.education;
  const strings: (string | number | null | undefined)[] = [
    p.fullName, e.degree, e.branch, e.institution, e.batch, e.cgpa?.value, e.cgpa?.scale, p.githubUsername, p.experienceMonths,
    p.contact?.email, p.contact?.phone, p.contact?.linkedinUrl, p.contact?.portfolioUrl, p.contact?.city,
    ...p.skills.map((s) => s.name),
    ...p.projects.flatMap((pr) => [pr.name, pr.description, pr.url, ...pr.skills]),
    ...extra,
  ];
  const skills = [...p.skills.map((s) => s.name), ...p.projects.flatMap((pr) => pr.skills)];
  return factSetFrom(strings, skills);
}

const NUMBER = /(?<![a-z])\d+(?:[.,]\d+)*\s*%?/gi;

// "one" is left out: it is everyday English ("one of the", "one last follow-up").
const NUMBER_WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, dozen: 12, lakh: 100000, million: 1000000,
};
const SPELLED = new RegExp(`\\b(?:${Object.keys(NUMBER_WORDS).join("|")})\\b`, "gi");

/** True when the word at `index` opens a sentence (or a line, bullet or label value), where capitals prove nothing. */
function sentenceStart(text: string, index: number): boolean {
  const before = text.slice(0, index).replace(/[\s"'“‘(\[]+$/, "");
  return before === "" || /[.!?:\n•\-–—|]$/.test(before);
}

export function factLock(facts: FactSet, text: string): { ok: boolean; violations: FactViolation[] } {
  const violations: FactViolation[] = [];
  const seen = new Set<string>();
  const add = (v: FactViolation) => {
    const k = `${v.kind}:${v.value.toLowerCase()}`;
    if (!seen.has(k)) {
      seen.add(k);
      violations.push(v);
    }
  };

  // Strip URLs and emails first: they are checked as whole tokens.
  const urls = text.match(/https?:\/\/\S+|[\w.+-]+@[\w-]+\.[\w.]+|\b[\w-]+\.(?:com|in|io|dev|org|me|app|ai)\/\S*/g) ?? [];
  for (const u of urls) {
    const toks = tokenize(u);
    if (!toks.every((t) => facts.tokens.has(t) || ["https", "http", "www", "com", "in", "io", "dev", "org", "github.com", "linkedin.com"].includes(t))) add({ kind: "name", value: u });
  }
  const plain = urls.reduce((s, u) => s.replace(u, " "), text);

  for (const m of plain.matchAll(NUMBER)) {
    const raw = m[0].replace(/\s+/g, "");
    const n = raw.replace(/,/g, "").replace(/%$/, "");
    // A percentage is only vouched for by the same percentage: "10%" must not pass because "10" is a CGPA scale.
    const ok = raw.endsWith("%") ? facts.tokens.has(`${n}%`) : facts.tokens.has(n) || facts.tokens.has(raw.toLowerCase());
    if (!ok) add({ kind: "number", value: raw });
  }
  for (const m of plain.matchAll(SPELLED)) {
    const w = m[0].toLowerCase();
    if (!facts.tokens.has(w) && !facts.tokens.has(String(NUMBER_WORDS[w]))) add({ kind: "number", value: m[0] });
  }

  const skillWords = new Set<string>();
  for (const s of findSkillsInText(plain)) {
    skillWords.add(normalizeSkill(s).toLowerCase());
    const k = normalizeSkill(s);
    if (!facts.skills.has(k) && !facts.tokens.has(k.toLowerCase())) add({ kind: "skill", value: s });
  }

  // Capitalised words that aren't at the start of a sentence are names (people, companies, products).
  // Every capitalised word is looked at, whatever comes before it: "(Google)", "SQL Google" and quotes included.
  for (const m of plain.matchAll(/(?<![A-Za-z0-9.+#&-])[A-Z][A-Za-z0-9.+#&-]*/g)) {
    if (sentenceStart(plain, m.index!)) continue;
    const w = m[0].replace(/[.]+$/, "");
    const lw = w.toLowerCase();
    if (skillWords.has(normalizeSkill(w).toLowerCase())) continue;
    if (SAFE_CAPS.has(lw) || facts.tokens.has(lw) || facts.skills.has(normalizeSkill(w))) continue;
    if (tokenize(w).every((t) => facts.tokens.has(t) || SAFE_CAPS.has(t))) continue;
    add({ kind: "name", value: w });
  }
  return { ok: violations.length === 0, violations };
}
