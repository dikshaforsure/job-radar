import { evaluateEligibility, normalizeSkill, scoreJob, SKILLS, skillEvidenceMap, type Profile } from "@jobradar/shared";
import { aiAvailable } from "../config.js";
import { AiUnavailableError, runAiTask } from "../ai/runAiTask.js";
import { fitCheckTask } from "../ai/tasks.js";
import { keepGrounded } from "../lib/grounding.js";

interface JobLike {
  title: string;
  descriptionText: string;
  structured: Parameters<typeof evaluateEligibility>[1];
  firstSeenAt: Date;
}

/** A readable text version of the profile. AI quotes are checked against exactly this text. */
export function profileText(p: Profile): string {
  const e = p.education;
  const lines = [
    `Education: ${[e.degree, e.branch, e.institution].filter(Boolean).join(", ")}${e.batch ? `, graduating ${e.batch}` : ""}${e.cgpa ? `, CGPA ${e.cgpa.value}/${e.cgpa.scale}` : ""}`,
    `Skills: ${p.skills.map((s) => s.name).join(", ")}`,
    ...p.projects.map((pr) => `Project ${pr.name}: ${pr.description} (${pr.skills.join(", ")})`),
    `Experience: ${p.experienceMonths} months`,
  ];
  return lines.join("\n");
}

/** The sentence in the JD that mentions a skill (any alias), for an honest quote. */
function jdSentenceFor(skill: string, jd: string): string | null {
  const aliases = [skill, ...(SKILLS[skill]?.aliases ?? [])].map((a) => a.toLowerCase());
  const sentences = jd.split(/(?<=[.!?\n])\s+/);
  const hit = sentences.find((s) => aliases.some((a) => s.toLowerCase().includes(a)));
  // Drop list bullets so the quote starts at the words themselves.
  return hit ? hit.trim().replace(/^[-•*–—\s]+/, "").slice(0, 220) : null;
}

/** One plain sentence on how the profile backs a skill. */
function profileEvidenceFor(skill: string, p: Profile, weight: number): string {
  const proj = p.projects.find((pr) => pr.skills.some((s) => normalizeSkill(s) === skill));
  if (proj) return `Used in your project ${proj.name}.`;
  if (weight >= 0.8) return "Marked as used in a project.";
  return "In your skills, not shown in a project yet.";
}

/**
 * Fit check: a deterministic core (eligibility, skills matched/missing with quotes) that always
 * works, plus an optional AI narrative whose every claim must quote the profile or the JD.
 */
export async function fitCheck(profile: Profile, job: JobLike, userId: string) {
  const eligibility = evaluateEligibility(profile, job.structured);
  const score = scoreJob(profile, { title: job.title, structured: job.structured, firstSeenAt: job.firstSeenAt });
  const have = skillEvidenceMap(profile);

  const strengths = score.matchedMustHave.map((s) => ({
    skill: s,
    evidence: profileEvidenceFor(s, profile, have.get(s) ?? 0),
    backed: (have.get(s) ?? 0) >= 0.8,
    jobQuote: jdSentenceFor(s, job.descriptionText),
  }));
  const gaps = score.missingMustHave.map((s) => ({
    skill: s,
    jobQuote: jdSentenceFor(s, job.descriptionText),
    suggestion: `If you have used ${s}, add it to your profile with the project where you used it. If not, a small project with ${s} would close this gap.`,
  }));

  let narrative: { summary: string; strengths: { point: string; quote: string }[]; gaps: { point: string; quote: string; suggestion: string }[]; droppedClaims: number } | null = null;
  let aiNote: string | null = null;
  if (aiAvailable()) {
    try {
      const pText = profileText(profile);
      const jText = `${job.title}\n${job.descriptionText.slice(0, 10000)}`;
      const ai = await runAiTask(fitCheckTask, { PROFILE: pText, JOB: jText }, { userId });
      const s = keepGrounded(ai.strengths, pText);
      const g = keepGrounded(ai.gaps, jText);
      narrative = { summary: ai.summary, strengths: s.kept, gaps: g.kept, droppedClaims: s.dropped + g.dropped };
    } catch (e) {
      if (!(e instanceof AiUnavailableError)) throw e;
      aiNote = e.message;
    }
  }

  return {
    eligibility,
    score: { value: score.score, bucket: score.bucket, reasons: score.reasons, breakdown: score.breakdown },
    strengths,
    gaps,
    ambiguities: job.structured.ambiguities,
    narrative,
    aiNote,
  };
}
