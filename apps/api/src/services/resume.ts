import { extractText, getDocumentProxy } from "unpdf";
import { extractCgpa, findSkillsInText, normalizeSkill, type Profile } from "@jobradar/shared";
import { aiAvailable } from "../config.js";
import { AiUnavailableError, runAiTask } from "../ai/runAiTask.js";
import { extractResumeTask, type ResumeExtraction } from "../ai/tasks.js";
import { HttpError } from "../lib/http.js";

export async function pdfToText(buf: Buffer): Promise<string> {
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new HttpError(415, "Please upload a PDF file.", "not_pdf");
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: true });
    return (Array.isArray(text) ? text.join("\n") : text).replace(/\u0000/g, "").trim();
  } catch {
    throw new HttpError(422, "This PDF couldn't be read. Try exporting it again, or fill your profile in by hand.", "pdf_unreadable");
  }
}

const DEGREE_RE = /\b(B\.?\s?Tech|B\.?\s?E\b|M\.?\s?Tech|BCA|MCA|B\.?\s?Sc|M\.?\s?Sc)\b/i;
const BRANCH_RE = /\b(Computer Science(?: and| &)? Engineering|Computer Science|Information Technology|Electronics(?: and| &)? Communication|Electrical(?: and| &)? Electronics|Mechanical|Civil|CSE|ECE|EEE|IT)\b/i;

/** Rule-based fallback so the app works without an AI key. The user reviews every field anyway. */
export function ruleResumeDraft(text: string): ResumeExtraction {
  const eduIdx = text.search(DEGREE_RE);
  const eduWindow = eduIdx >= 0 ? text.slice(eduIdx, eduIdx + 400) : text.slice(0, 1500);
  const years = [...eduWindow.matchAll(/\b(20[1-3]\d)\b/g)].map((m) => Number(m[1]));
  const cg = extractCgpa(eduWindow.replace(/\b(cgpa|gpa|cpi)\s*[:\-]?\s*/i, "CGPA "));
  const gh = text.match(/github\.com\/([a-z0-9-]{1,39})/i);
  const firstLine = text.split(/\n/).map((l) => l.trim()).find((l) => /^[A-Za-z][A-Za-z .'-]{2,40}$/.test(l));
  return {
    fullName: firstLine ?? null,
    degree: eduWindow.match(DEGREE_RE)?.[1] ?? null,
    branch: eduWindow.match(BRANCH_RE)?.[1] ?? null,
    institution: null,
    graduationYear: years.length ? Math.max(...years) : null,
    cgpa: cg?.value ?? null,
    cgpaScale: cg?.scale ?? null,
    skills: findSkillsInText(text),
    projects: [],
    experienceMonths: 0,
    githubUsername: gh?.[1] ?? null,
  };
}

/** Convert an extraction into a profile draft. Nothing is saved until the user confirms. */
export function draftToProfile(d: ResumeExtraction, existing?: Profile | null): Profile {
  const scale = d.cgpaScale === 4 || d.cgpaScale === 100 ? d.cgpaScale : 10;
  const projectSkills = new Set(d.projects.flatMap((p) => p.skills.map(normalizeSkill)));
  const skills = [...new Set(d.skills.map(normalizeSkill))].slice(0, 60).map((name) => ({
    name,
    evidence: projectSkills.has(name) ? ("project" as const) : ("claimed" as const),
  }));
  return {
    fullName: d.fullName,
    education: {
      degree: d.degree,
      branch: d.branch,
      institution: d.institution,
      batch: d.graduationYear,
      cgpa: d.cgpa != null && d.cgpa > 0 && d.cgpa <= scale ? { value: d.cgpa, scale } : null,
      activeBacklogs: existing?.education.activeBacklogs ?? null,
    },
    skills,
    projects: d.projects.slice(0, 12).map((p) => ({
      name: p.name.slice(0, 120),
      description: p.description.slice(0, 2000),
      skills: [...new Set(p.skills.map(normalizeSkill))].slice(0, 30),
      url: p.url && /^https?:\/\//.test(p.url) ? p.url.slice(0, 500) : null,
    })),
    experienceMonths: Math.max(0, Math.min(600, d.experienceMonths || 0)),
    githubUsername: d.githubUsername,
    preferences: existing?.preferences ?? { roles: [], locations: [], modes: [], jobTypes: [], minStipendMonthly: null, minCtcLpa: null },
  };
}

export async function extractResume(text: string, userId: string): Promise<{ draft: ResumeExtraction; source: "ai" | "rules"; note?: string }> {
  if (text.length < 80) throw new HttpError(422, "Very little text was found. Is this a scanned image? Fill your profile in by hand.", "no_text");
  if (aiAvailable()) {
    try {
      return { draft: await runAiTask(extractResumeTask, { RESUME: text }, { userId, cache: false }), source: "ai" };
    } catch (e) {
      if (!(e instanceof AiUnavailableError)) throw e;
      return { draft: ruleResumeDraft(text), source: "rules", note: e.message };
    }
  }
  return { draft: ruleResumeDraft(text), source: "rules" };
}
