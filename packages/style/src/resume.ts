import { normalizeSkill, skillEvidenceMap, type JobStructured, type Profile } from "@jobradar/shared";

/** A resume as data. Rendered to an ATS-friendly one-column PDF by the API. */
export interface ResumeDoc {
  name: string;
  contact: string[];
  summary: string;
  education: { degree: string; institution: string; detail: string }[];
  skills: string[];
  /** Skills from `skills` that the target job asks for, shown first and in bold. */
  highlighted: string[];
  projects: { name: string; url: string | null; skills: string[]; bullets: string[] }[];
  target: { title: string; companyName: string } | null;
}

export interface TargetJob {
  title: string;
  companyName: string;
  structured: Pick<JobStructured, "mustHaveSkills" | "niceToHaveSkills">;
}

const sentences = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim().replace(/^[-*•]\s*/, ""))
    .filter((x) => x.length > 2);

const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function educationLine(p: Profile) {
  const e = p.education;
  const bits = [e.batch ? `Batch of ${e.batch}` : null, e.cgpa ? `CGPA ${e.cgpa.value}/${e.cgpa.scale}` : null].filter(Boolean);
  return { degree: [e.degree, e.branch].filter(Boolean).join(", "), institution: e.institution ?? "", detail: bits.join(" · ") };
}

/**
 * Build the resume from the profile alone. With a target job, the skills it asks for come first
 * and the three projects that use them most are chosen. Every word comes from the profile, so
 * the deterministic version always passes fact-lock.
 */
export function buildResume(p: Profile, job?: TargetJob | null): ResumeDoc {
  const have = skillEvidenceMap(p);
  const allSkills = [...new Set([...p.skills.map((s) => s.name), ...p.projects.flatMap((pr) => pr.skills)])];
  const wanted = job ? new Set([...job.structured.mustHaveSkills, ...job.structured.niceToHaveSkills].map(normalizeSkill)) : new Set<string>();
  const must = job ? new Set(job.structured.mustHaveSkills.map(normalizeSkill)) : new Set<string>();
  const rank = (s: string) => {
    const k = normalizeSkill(s);
    return (must.has(k) ? 4 : wanted.has(k) ? 2 : 0) + (have.get(k) ?? 0);
  };
  const skills = [...allSkills].sort((a, b) => rank(b) - rank(a) || a.localeCompare(b));
  const highlighted = skills.filter((s) => wanted.has(normalizeSkill(s)));

  const projectScore = (pr: Profile["projects"][number]) => pr.skills.filter((s) => wanted.has(normalizeSkill(s))).length * 2 + pr.skills.length * 0.1;
  const projects = (job ? [...p.projects].sort((a, b) => projectScore(b) - projectScore(a)).slice(0, 3) : p.projects.slice(0, 4)).map((pr) => ({
    name: pr.name,
    url: pr.url ?? null,
    skills: job ? [...pr.skills].sort((a, b) => rank(b) - rank(a)) : pr.skills,
    bullets: sentences(pr.description).slice(0, 4),
  }));

  const e = p.education;
  const who = [e.degree, e.branch].filter(Boolean).join(" ");
  const lead = who ? `${who} student${e.batch ? ` graduating in ${e.batch}` : ""}${e.institution ? ` at ${e.institution}` : ""}.` : "";
  const topSkills = (highlighted.length ? highlighted : skills).slice(0, 4);
  const built = projects.length ? `Built ${list(projects.slice(0, 2).map((x) => x.name))}${topSkills.length ? ` using ${list(topSkills)}` : ""}.` : topSkills.length ? `Works with ${list(topSkills)}.` : "";

  const c = p.contact;
  const contact = [c?.email, c?.phone, c?.city, c?.linkedinUrl, p.githubUsername ? `github.com/${p.githubUsername}` : null, c?.portfolioUrl].filter((x): x is string => !!x);

  return {
    name: p.fullName ?? "",
    contact,
    summary: [lead, built].filter(Boolean).join(" "),
    education: e.degree || e.institution ? [educationLine(p)] : [],
    skills,
    highlighted,
    projects,
    target: job ? { title: job.title, companyName: job.companyName } : null,
  };
}

/** Plain-text lines of a resume, used for the diff view and fact-lock checks. */
export function resumeLines(d: ResumeDoc): string[] {
  return [
    d.name,
    d.contact.join(" | "),
    "SUMMARY",
    d.summary,
    "EDUCATION",
    ...d.education.flatMap((e) => [`${e.degree}, ${e.institution}`, e.detail]),
    "SKILLS",
    d.skills.join(", "),
    "PROJECTS",
    ...d.projects.flatMap((p) => [`${p.name}${p.url ? ` (${p.url})` : ""}`, p.skills.length ? `Skills: ${p.skills.join(", ")}` : "", ...p.bullets.map((b) => `• ${b}`)]),
  ].filter((l) => l.trim() !== "");
}

export interface DiffLine {
  op: "same" | "add" | "del";
  text: string;
}

/** Line diff (LCS) between two resumes. Small inputs, so O(n·m) is fine. */
export function diffResume(a: ResumeDoc, b: ResumeDoc): DiffLine[] {
  return diffLines(resumeLines(a), resumeLines(b));
}

export function diffLines(x: string[], y: string[]): DiffLine[] {
  const n = x.length;
  const m = y.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = x[i] === y[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ op: "same", text: x[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ op: "del", text: x[i++]! });
    else out.push({ op: "add", text: y[j++]! });
  }
  while (i < n) out.push({ op: "del", text: x[i++]! });
  while (j < m) out.push({ op: "add", text: y[j++]! });
  return out;
}
