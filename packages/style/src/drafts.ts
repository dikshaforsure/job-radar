import { normalizeSkill, skillEvidenceMap, type Profile } from "@jobradar/shared";
import type { TargetJob } from "./resume.js";

/** Questions most Indian application forms ask. Answers start empty until the user fills them. */
export const DEFAULT_QUESTIONS: { key: string; question: string }[] = [
  { key: "notice_period", question: "What is your notice period?" },
  { key: "relocate", question: "Are you willing to relocate?" },
  { key: "phone", question: "Phone number" },
  { key: "linkedin", question: "LinkedIn profile URL" },
  { key: "github", question: "GitHub profile URL" },
  { key: "portfolio", question: "Portfolio or website" },
  { key: "expected_ctc", question: "Expected CTC" },
  { key: "why_company", question: "Why do you want to work here?" },
  { key: "work_auth_india", question: "Are you authorised to work in India?" },
];

export interface BankAnswer {
  key: string;
  question: string;
  answer: string;
}

export interface DraftAnswer extends BankAnswer {
  /** bank: your saved answer · profile: filled from your profile · draft: written for this job, review it · empty: you need to answer */
  source: "bank" | "profile" | "draft" | "empty";
}

const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function matchedSkills(p: Profile, job: TargetJob): string[] {
  const have = skillEvidenceMap(p);
  return [...job.structured.mustHaveSkills, ...job.structured.niceToHaveSkills].filter((s) => have.has(normalizeSkill(s))).slice(0, 3);
}

function bestProject(p: Profile, job: TargetJob) {
  const want = new Set(job.structured.mustHaveSkills.map(normalizeSkill));
  return [...p.projects].sort((a, b) => b.skills.filter((s) => want.has(normalizeSkill(s))).length - a.skills.filter((s) => want.has(normalizeSkill(s))).length)[0];
}

function fromProfile(key: string, p: Profile): string {
  const c = p.contact;
  switch (key) {
    case "phone":
      return c?.phone ?? "";
    case "linkedin":
      return c?.linkedinUrl ?? "";
    case "github":
      return p.githubUsername ? `https://github.com/${p.githubUsername}` : "";
    case "portfolio":
      return c?.portfolioUrl ?? "";
    default:
      return "";
  }
}

/** Saved answers first, then what the profile already says, then a job-specific draft for "why us". */
export function draftAnswers(p: Profile, bank: BankAnswer[], job: TargetJob): DraftAnswer[] {
  const byKey = new Map(bank.map((b) => [b.key, b]));
  const keys = [...new Set([...DEFAULT_QUESTIONS.map((q) => q.key), ...bank.map((b) => b.key)])];
  return keys.map((key) => {
    const question = byKey.get(key)?.question ?? DEFAULT_QUESTIONS.find((q) => q.key === key)?.question ?? key;
    const saved = byKey.get(key)?.answer?.trim();
    if (key === "why_company") {
      const skills = matchedSkills(p, job);
      const proj = bestProject(p, job);
      const lines = [
        `The ${job.title} role at ${job.companyName} asks for ${skills.length ? list(skills) : "skills I want to grow in"}.`,
        proj ? `I used ${list(proj.skills.slice(0, 3))} to build ${proj.name}, so I can start contributing early.` : "",
        saved ? saved : "",
      ].filter(Boolean);
      return { key, question, answer: lines.join(" "), source: "draft" as const };
    }
    if (saved) return { key, question, answer: saved, source: "bank" as const };
    const prof = fromProfile(key, p);
    return { key, question, answer: prof, source: prof ? ("profile" as const) : ("empty" as const) };
  });
}

export type OutreachKind = "email" | "linkedin" | "referral";

export interface OutreachDraft {
  subject: string | null;
  text: string;
}

export const LINKEDIN_NOTE_MAX = 300;

/**
 * Short, factual follow-up notes. They state what you applied for and one concrete thing you built;
 * no flattery and no claims the profile can't back.
 */
export function draftOutreach(kind: OutreachKind, p: Profile, job: TargetJob, opts: { appliedOn?: string | null } = {}): OutreachDraft {
  const name = p.fullName ?? "";
  const first = name.split(" ")[0] ?? "";
  const skills = matchedSkills(p, job);
  const proj = bestProject(p, job);
  const e = p.education;
  const who = [e.degree, e.branch].filter(Boolean).join(" ");
  const intro = who ? `I'm a ${who} student${e.batch ? ` from the ${e.batch} batch` : ""}${e.institution ? ` at ${e.institution}` : ""}.` : "";
  const built = proj ? `I built ${proj.name} using ${list(proj.skills.slice(0, 3))}.` : "";

  if (kind === "linkedin") {
    const parts = [`Hi, I applied for the ${job.title} role at ${job.companyName}.`, built, skills.length ? `The role asks for ${list(skills)}, which I've used.` : "", "Could I ask you a quick question about the team?"];
    let text = parts.filter(Boolean).join(" ");
    // Drop optional sentences until it fits LinkedIn's 300 character limit.
    for (const drop of [2, 1]) {
      if (text.length <= LINKEDIN_NOTE_MAX) break;
      parts[drop] = "";
      text = parts.filter(Boolean).join(" ");
    }
    if (text.length > LINKEDIN_NOTE_MAX) text = `${text.slice(0, LINKEDIN_NOTE_MAX - 1).replace(/\s+\S*$/, "")}?`;
    return { subject: null, text };
  }

  if (kind === "referral") {
    return {
      subject: `Referral request: ${job.title} at ${job.companyName}`,
      text: [
        "Hi,",
        "",
        `${intro} I'm applying for the ${job.title} role at ${job.companyName}. ${built}`.trim(),
        skills.length ? `The posting asks for ${list(skills)}, and those are what I use most.` : "",
        "",
        "Would you be open to referring me? I can send my resume and the job link.",
        "",
        "Thanks,",
        first || name,
      ]
        .filter((l, i, a) => l !== "" || a[i - 1] !== "")
        .join("\n"),
    };
  }

  return {
    subject: `${job.title} application${name ? `: ${name}` : ""}`,
    text: [
      "Hi,",
      "",
      `I applied for the ${job.title} role at ${job.companyName}${opts.appliedOn ? ` on ${opts.appliedOn}` : ""}. ${intro}`.trim(),
      [built, skills.length ? `The role asks for ${list(skills)}, which I've worked with.` : ""].filter(Boolean).join(" "),
      "",
      "Could you tell me whether my application is still being considered?",
      "",
      "Thanks,",
      name,
    ]
      .filter((l, i, a) => l !== "" || a[i - 1] !== "")
      .join("\n"),
  };
}
