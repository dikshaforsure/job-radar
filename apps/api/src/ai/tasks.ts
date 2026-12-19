import { z } from "zod";
import type { AiTask } from "./runAiTask.js";

// Schemas are deliberately flat and nullable: smaller structured-output schemas fail less often.

export const ResumeExtraction = z.object({
  fullName: z.string().nullable(),
  degree: z.string().nullable().describe("e.g. B.Tech, B.E., BCA, MCA, M.Tech"),
  branch: z.string().nullable().describe("e.g. CSE, IT, ECE"),
  institution: z.string().nullable(),
  graduationYear: z.number().int().nullable().describe("Expected or actual year of graduation for the main degree"),
  cgpa: z.number().nullable(),
  cgpaScale: z.number().nullable().describe("10, 4, or 100 for a percentage"),
  skills: z.array(z.string()).describe("Technical skills explicitly written in the resume"),
  projects: z.array(
    z.object({
      name: z.string(),
      description: z.string().describe("One or two sentences, using the resume's own words"),
      skills: z.array(z.string()),
      url: z.string().nullable(),
    }),
  ),
  experienceMonths: z.number().int().describe("Total months of internships and jobs; 0 if none"),
  githubUsername: z.string().nullable(),
});
export type ResumeExtraction = z.infer<typeof ResumeExtraction>;

export const extractResumeTask: AiTask<ResumeExtraction> = {
  name: "extract_resume",
  promptVersion: "resume-v1",
  personal: true,
  maxOutputTokens: 2500,
  schema: ResumeExtraction,
  system: `You extract facts from a student's resume into JSON.
Rules:
- Copy only what the resume states. Never invent skills, numbers, dates or projects.
- If something isn't stated, use null (or an empty list).
- graduationYear is the passing-out year of the main degree (a range like 2022–2026 means 2026).
- Keep project descriptions short and in the resume's own words.`,
};

export const JdExtraction = z.object({
  level: z.enum(["intern", "new_grad", "junior", "not_fresher", "unknown"]),
  batches: z.array(z.number().int()).nullable().describe("Eligible graduation years, only if stated"),
  experienceMin: z.number().nullable(),
  experienceMax: z.number().nullable(),
  degrees: z.array(z.string()).nullable(),
  branches: z.array(z.string()).nullable(),
  minCgpa: z.number().nullable(),
  minCgpaScale: z.number().nullable(),
  maxActiveBacklogs: z.number().int().nullable(),
  mustHaveSkills: z.array(z.string()),
  niceToHaveSkills: z.array(z.string()),
  stipendMonthlyInr: z.number().nullable(),
  ctcLpaMin: z.number().nullable(),
  ctcLpaMax: z.number().nullable(),
  requiresForeignWorkAuth: z.boolean(),
  deadline: z.string().nullable().describe("ISO date if an application deadline is stated"),
  ambiguities: z.array(z.string()).describe("Short notes about vague or contradictory requirements, e.g. 'Says freshers but asks for 2 years'"),
});
export type JdExtraction = z.infer<typeof JdExtraction>;

export const extractJdTask: AiTask<JdExtraction> = {
  name: "extract_jd",
  promptVersion: "jd-v1",
  maxOutputTokens: 1200,
  schema: JdExtraction,
  system: `You read a job description and extract eligibility facts as JSON for Indian students and freshers.
Rules:
- Only extract what the text states. Use null when it isn't stated. Do not guess batch years.
- mustHaveSkills: technologies the JD clearly requires. niceToHaveSkills: "preferred", "good to have", "bonus".
- Use short canonical skill names (React, Node.js, SQL, Java, Python, Docker, AWS…).
- level: intern (internship/trainee), new_grad (0–1 years, graduate, fresher), junior (1–2 years, SDE-1/II), not_fresher (3+ years, senior, lead).
- Pay: convert "6-8 LPA" to ctcLpaMin 6 and ctcLpaMax 8; a monthly stipend to stipendMonthlyInr. Leave null if not in INR.
- ambiguities: point out vague wording a student would want clarified. At most 4 short notes.`,
};

export const FitNarrative = z.object({
  summary: z.string().describe("Two sentences, plain and honest, no hype"),
  strengths: z.array(z.object({ point: z.string(), quote: z.string().describe("Exact words copied from the PROFILE") })),
  gaps: z.array(
    z.object({
      point: z.string(),
      quote: z.string().describe("Exact words copied from the JOB"),
      suggestion: z.string().describe("A concrete, truthful next step; never suggest claiming skills the student lacks"),
    }),
  ),
});
export type FitNarrative = z.infer<typeof FitNarrative>;

export const fitCheckTask: AiTask<FitNarrative> = {
  name: "fit_check",
  promptVersion: "fit-v2",
  personal: true,
  maxOutputTokens: 1200,
  schema: FitNarrative,
  system: `You compare a student's profile with one job and explain the fit honestly, speaking to the student.
Rules:
- Always say "you" and "your", never "the candidate" or "the student".
- Every strength must include a quote copied word-for-word from the PROFILE block.
- Every gap must include a quote copied word-for-word from the JOB block.
- At most 4 strengths and 4 gaps. Plain words, no hype, no promises about getting selected.
- Suggestions must be truthful actions (build a small project, revise a topic, add a missing detail the student actually has).`,
};
