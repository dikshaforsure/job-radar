import { normalizeSkill } from "./skills.js";

/**
 * Learning feed: what you save, apply to and dismiss nudges future ranking. Signals fade with a
 * 30-day half-life so last month's interests don't outweigh this week's.
 */
export interface LearnEvent {
  type: "save" | "apply" | "dismiss";
  /** Dismiss reason (DismissReason) when type is dismiss. */
  reason?: string | null;
  at: Date;
  job: { companyName: string; title: string; skills: string[] };
}

export interface Affinity {
  skills: Record<string, number>;
  companies: Record<string, number>;
  roles: Record<string, number>;
}

export const HALF_LIFE_DAYS = 30;
const WEIGHT = { save: 1, apply: 2, dismiss: -1.5 } as const;

const ROLE_WORDS: [string, RegExp][] = [
  ["frontend", /front[- ]?end|\bui\b|react|web developer/i],
  ["backend", /back[- ]?end|server|\bapi\b|platform/i],
  ["full stack", /full[- ]?stack/i],
  ["data", /\bdata\b|analytics|\bbi\b/i],
  ["machine learning", /machine learning|\bml\b|\bai\b|deep learning|llm/i],
  ["mobile", /android|ios|mobile|flutter|react native/i],
  ["devops", /devops|\bsre\b|site reliability|cloud|infrastructure/i],
  ["qa", /\bqa\b|\btest|quality/i],
  ["security", /security|appsec/i],
];

export const roleKeys = (title: string) => ROLE_WORDS.filter(([, re]) => re.test(title)).map(([k]) => k);
const companyKey = (name: string) => name.trim().toLowerCase();

export function decay(at: Date, now: Date): number {
  const days = Math.max(0, (now.getTime() - at.getTime()) / 864e5);
  return 0.5 ** (days / HALF_LIFE_DAYS);
}

export function learnAffinity(events: LearnEvent[], now: Date = new Date()): Affinity {
  const a: Affinity = { skills: {}, companies: {}, roles: {} };
  const add = (bag: Record<string, number>, k: string, v: number) => {
    bag[k] = (bag[k] ?? 0) + v;
  };
  for (const e of events) {
    const w = WEIGHT[e.type] * decay(e.at, now);
    if (e.type === "dismiss" && (e.reason === "company" || e.reason === "not_interested_company")) {
      add(a.companies, companyKey(e.job.companyName), w);
      continue;
    }
    if (e.type === "dismiss" && (e.reason === "role" || e.reason === "wrong_role")) {
      for (const r of roleKeys(e.job.title)) add(a.roles, r, w);
      continue;
    }
    // Location, pay and eligibility dismissals say nothing about taste in skills or companies.
    if (e.type === "dismiss" && e.reason && ["location", "pay", "not_eligible"].includes(e.reason)) continue;
    add(a.companies, companyKey(e.job.companyName), w);
    for (const r of roleKeys(e.job.title)) add(a.roles, r, w);
    const skills = [...new Set(e.job.skills.map(normalizeSkill))];
    // Spread the weight over the job's skills so a 12-skill posting doesn't count 12 times.
    for (const s of skills) add(a.skills, s, w / Math.max(1, Math.sqrt(skills.length)));
  }
  return a;
}

export interface Boost {
  points: number;
  reason: string | null;
}

const MAX_BOOST = 10;

/** Points to add to a job's 0–100 match score, capped at ±10, with a "because you…" reason. */
export function affinityBoost(a: Affinity, job: { companyName: string; title: string; skills: string[] }): Boost {
  const parts: { v: number; why: string }[] = [];
  const c = a.companies[companyKey(job.companyName)];
  if (c) parts.push({ v: c * 2, why: c > 0 ? `Because you saved or applied to ${job.companyName} roles` : "" });
  for (const r of roleKeys(job.title)) {
    const v = a.roles[r];
    if (v) parts.push({ v: v * 1.5, why: v > 0 ? `Because you've been saving ${r} roles` : "" });
  }
  for (const s of new Set(job.skills.map(normalizeSkill))) {
    const v = a.skills[s];
    if (v) parts.push({ v, why: v > 0 ? `Because you saved roles using ${s}` : "" });
  }
  const total = parts.reduce((n, p) => n + p.v, 0);
  const points = Math.max(-MAX_BOOST, Math.min(MAX_BOOST, Math.round(total * 2)));
  const best = parts.filter((p) => p.v > 0).sort((x, y) => y.v - x.v)[0];
  return { points, reason: points > 0 && best ? best.why : null };
}
