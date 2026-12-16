/**
 * Humanizer lint: catches the patterns that make writing read as machine-made. Job Radar's own
 * rule set (inspired by common "AI tells" lists), applied to every resume line, answer and
 * outreach draft before the user sees it. Any AI rewrite that fails it is thrown away.
 */
export type LintRule = "stock_word" | "not_x_but_y" | "dash" | "sales_word" | "chatbot_residue" | "exclamation";

export interface LintIssue {
  rule: LintRule;
  match: string;
  index: number;
}

export interface LintResult {
  ok: boolean;
  issues: LintIssue[];
}

const STOCK_WORDS = [
  "delve", "delves", "delving", "tapestry", "testament", "leverage", "leveraged", "leveraging", "utilize", "utilized", "utilizing",
  "seamless", "seamlessly", "robust", "cutting-edge", "synergy", "spearheaded", "passionate", "dynamic", "innovative",
  "game-changer", "game-changing", "realm", "landscape", "embark", "embarked", "elevate", "unlock", "empower", "empowering",
  "foster", "fostering", "meticulous", "meticulously", "pivotal", "holistic", "vibrant", "showcase", "showcasing", "harness",
  "harnessing", "intricate", "journey", "thrilled", "honed", "endeavor", "endeavour", "paramount", "multifaceted", "bustling",
  "ever-evolving", "fast-paced", "go-getter", "results-driven", "detail-oriented", "self-starter", "synergize", "streamline",
];
const SALES_WORDS = [
  "world-class", "best-in-class", "revolutionary", "unparalleled", "amazing", "incredible", "exceptional", "outstanding",
  "unique opportunity", "rockstar", "ninja", "guru", "superstar", "unmatched", "second to none", "top-notch", "stellar",
];
const RESIDUE = [
  /\bas an ai\b/i,
  /\bi hope (this|my) (email|message|note) finds you( well)?\b/i,
  /^\s*(certainly|absolutely|of course|sure)[!,.]/im,
  /\bhere(?:'s| is) (a|an|the|your) (draft|version|revised|updated)\b/i,
  /\bi'?d be (happy|glad) to\b/i,
  /\bfeel free to\b/i,
  /\blet me know if you (need|want|would like)\b/i,
  /\bin conclusion\b/i,
  /\bgreat question\b/i,
  /\bi am writing to express\b/i,
  /\bi am (excited|eager) to\b/i,
];

const wordRe = (list: string[]) => new RegExp(`\\b(${list.map((w) => w.replace(/[-]/g, "[- ]")).join("|")})\\b`, "gi");
const STOCK_RE = wordRe(STOCK_WORDS);
const SALES_RE = wordRe(SALES_WORDS);
const NOT_X_BUT_Y = [/\bnot\s+(?:just|only|merely|simply)?\s*[^,.;!?\n]{1,50}?,?\s+but\s+(?:also\s+)?/gi, /\b(?:it'?s|this is|that'?s)\s+not\s+[^.;!?\n]{1,50}?[,;]\s*(?:it'?s|this is|that'?s)\b/gi];
// Em and en dashes, and a spaced hyphen used as a dash. Ranges like "2022-2026" are fine.
const DASH = /[—–]|\s-{1,2}\s/g;

export function lintText(text: string): LintResult {
  const issues: LintIssue[] = [];
  const push = (rule: LintRule, re: RegExp) => {
    for (const m of text.matchAll(re)) issues.push({ rule, match: m[0], index: m.index ?? 0 });
  };
  push("stock_word", STOCK_RE);
  for (const re of NOT_X_BUT_Y) push("not_x_but_y", re);
  push("dash", DASH);
  push("sales_word", SALES_RE);
  for (const re of RESIDUE) {
    const m = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    push("chatbot_residue", m);
  }
  push("exclamation", /!/g);
  issues.sort((a, b) => a.index - b.index);
  return { ok: issues.length === 0, issues };
}
