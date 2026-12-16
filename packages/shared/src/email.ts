import type { ApplicationStatus } from "./schemas.js";

/**
 * Inbound email tracking: the user forwards (or auto-forwards) recruiter mail to their private
 * Job Radar address. Rules classify it and match it to an application; the evidence sentence is
 * stored so the user can see why a card moved.
 */
export type EmailKind = "confirmation" | "rejection" | "interview" | "assessment" | "offer" | "other";

export interface InboundEmail {
  from: string;
  subject: string;
  text: string;
}

export interface EmailClass {
  kind: EmailKind;
  confidence: number;
  evidence: string;
}

/** Senders used by ATS platforms for candidate mail. Mail from them is almost always about an application. */
const ATS_SENDERS = /@([a-z0-9-]+\.)*(greenhouse\.io|greenhouse-mail\.io|lever\.co|hire\.lever\.co|ashbyhq\.com|workablemail\.com|workable\.com|smartrecruiters\.com|myworkday\.com|myworkdayjobs\.com|darwinbox\.(in|com)|keka\.com|zohorecruit\.(com|in)|icims\.com|successfactors\.(com|eu)|taleo\.net|hackerrank\.com|hackerearth\.com|codility\.com|mettl\.com|imocha\.io|codesignal\.com|freshteam\.com|calendly\.com)\b/i;

const PATTERNS: { kind: Exclude<EmailKind, "other">; re: RegExp; weight: number }[] = [
  { kind: "offer", re: /\b(offer letter|pleased to (extend|offer)|we('| a)re (delighted|happy|pleased) to offer|letter of intent|your offer)\b/i, weight: 0.9 },
  { kind: "rejection", re: /\b(not (to )?(be )?mov(e|ing) forward|decided to (proceed|move forward) with other|will not be (proceeding|moving forward)|unfortunately,? (we|after)|not been selected|regret to inform|position has been filled|no longer (under consideration|being considered)|other candidates whose)\b/i, weight: 0.9 },
  { kind: "assessment", re: /\b(online (assessment|test)|coding (test|challenge|assessment)|take[- ]home|hackerrank|hackerearth|codility|mettl|codesignal|assessment link|complete the (test|assessment))\b/i, weight: 0.8 },
  { kind: "interview", re: /\b(schedule (an|your|a) (interview|call)|interview (invitation|invite|slot|schedule)|invite you (to|for) (an|a)? ?(interview|conversation|chat|call)|next round|technical (round|interview)|hr round|calendly\.com|pick a time|availability for (an|a) (call|interview))\b/i, weight: 0.8 },
  { kind: "confirmation", re: /\b(thank(s| you) for (applying|your application|your interest)|we('ve| have) received your application|application (has been )?(received|submitted)|successfully applied)\b/i, weight: 0.7 },
];

/** Precedence when several patterns hit: the strongest outcome wins (a rejection often thanks you for applying too). */
const ORDER: EmailKind[] = ["offer", "rejection", "assessment", "interview", "confirmation"];

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function classifyEmail(email: InboundEmail): EmailClass {
  const all = [email.subject, ...sentences(email.text.slice(0, 20000))];
  const hits = new Map<EmailKind, { weight: number; evidence: string }>();
  for (const p of PATTERNS) {
    const s = all.find((x) => p.re.test(x));
    if (s) hits.set(p.kind, { weight: p.weight, evidence: s.slice(0, 280) });
  }
  const kind = ORDER.find((k) => hits.has(k));
  if (!kind) return { kind: "other", confidence: 0, evidence: "" };
  const h = hits.get(kind)!;
  const fromAts = ATS_SENDERS.test(email.from);
  return { kind, confidence: Math.min(1, h.weight + (fromAts ? 0.1 : 0)), evidence: h.evidence };
}

export interface MatchableApplication {
  id: string;
  companyName: string;
  title: string;
  /** Applied-to URL; its host can name the company (e.g. jobs.lever.co/acme). */
  url?: string | null;
}

const STOP = new Set(["pvt", "ltd", "private", "limited", "inc", "llp", "technologies", "technology", "solutions", "india", "the", "labs", "software", "services", "systems", "and", "group", "global"]);
const companyWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
const titleWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !["and", "the", "for", "with"].includes(w));

const has = (hay: string, word: string) => new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(hay);

/**
 * Pick the application an email is about: the company must appear (sender, display name, subject
 * or body, as a whole word); the job title breaks ties. Null when nothing matches or two tie.
 */
export function matchEmailToApplication(email: InboundEmail, apps: MatchableApplication[]): { applicationId: string; score: number } | null {
  const from = email.from.toLowerCase();
  const fromDomain = from.match(/@([a-z0-9.-]+)/)?.[1]?.replace(/[.-]/g, " ") ?? "";
  const subject = email.subject.toLowerCase();
  const body = email.text.slice(0, 5000).toLowerCase();
  const scored = apps.map((a) => {
    const cw = companyWords(a.companyName);
    if (!cw.length) return { applicationId: a.id, score: 0 };
    const inFrom = cw.every((w) => has(from, w) || has(fromDomain, w));
    const inSubject = cw.every((w) => has(subject, w));
    const inBody = cw.every((w) => has(body, w));
    if (!inFrom && !inSubject && !inBody) return { applicationId: a.id, score: 0 };
    let score = (inFrom ? 3 : 0) + (inSubject ? 2 : 0) + (inBody ? 1 : 0);
    const tw = titleWords(a.title);
    if (tw.length) score += Math.max((tw.filter((w) => has(subject, w)).length / tw.length) * 2, tw.filter((w) => has(body, w)).length / tw.length);
    return { applicationId: a.id, score };
  });
  scored.sort((x, y) => y.score - x.score);
  const [best, second] = scored;
  if (!best || best.score < 1) return null;
  if (second && Math.abs(second.score - best.score) < 1e-9) return null;
  return { applicationId: best.applicationId, score: Math.round(best.score * 100) / 100 };
}

const RANK: Record<ApplicationStatus, number> = { saved: 0, applied: 1, interview: 2, rejected: 3, offer: 4, withdrawn: 5 };

/** The status an email moves a card to, or null to keep the status and only refresh the "last heard" time. */
export function statusFromEmail(kind: EmailKind, current: ApplicationStatus): ApplicationStatus | null {
  if (current === "offer" || current === "withdrawn") return null;
  const target: ApplicationStatus | null =
    kind === "rejection" ? "rejected" : kind === "offer" ? "offer" : kind === "interview" || kind === "assessment" ? "interview" : kind === "confirmation" ? (current === "saved" ? "applied" : null) : null;
  if (!target || target === current) return null;
  // A late "thanks for applying" never pulls a card back from interview; a rejection after interview is real.
  if (target !== "rejected" && RANK[target] < RANK[current]) return null;
  return target;
}
