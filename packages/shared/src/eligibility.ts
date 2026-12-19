import type { Cgpa, JobStructured, Profile } from "./schemas.js";

export type CheckStatus = "pass" | "fail" | "unknown";
export type Eligibility = "eligible" | "needs_info" | "mismatch";

export interface EligibilityCheck {
  key: "batch" | "experience" | "degree" | "branch" | "cgpa" | "backlogs" | "location" | "work_auth" | "level";
  label: string;
  status: CheckStatus;
  /** Plain-language explanation shown to the candidate, e.g. "Requires 2025/2026 batch; yours is 2024". */
  detail: string;
  /** Hard requirements block applying when they fail. */
  hard: boolean;
}

export interface EligibilityResult {
  overall: Eligibility;
  checks: EligibilityCheck[];
}

/** Convert a grade to a 0–100 scale. CGPA/10 uses the common ×9.5 rule, so the result is approximate. */
export function toPercent(g: Cgpa): number {
  if (g.scale === 100) return g.value;
  if (g.scale === 10) return g.value * 9.5;
  return (g.value / 4) * 100;
}

function fmtGrade(g: Cgpa): string {
  return g.scale === 100 ? `${g.value}%` : `${g.value}/${g.scale}`;
}

function sameBranch(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const alias: Record<string, string> = {
    computerscience: "cse", computerscienceandengineering: "cse", computerengineering: "cse", cs: "cse",
    informationtechnology: "it", electronicsandcommunication: "ece", electronicscommunication: "ece",
    electricalandelectronics: "eee", electricalengineering: "ee", mechanical: "me", mechanicalengineering: "me",
    civil: "ce", civilengineering: "ce", aids: "aids", aiml: "aids", datascience: "aids", artificialintelligence: "aids",
  };
  const ka = alias[norm(a)] ?? norm(a);
  const kb = alias[norm(b)] ?? norm(b);
  return ka === kb;
}

function sameDegree(profileDegree: string, required: string): boolean {
  const p = profileDegree.toLowerCase().replace(/[^a-z]/g, "");
  const r = required.toLowerCase().replace(/[^a-z]/g, "");
  if (r.includes(p) || p.includes(r)) return true;
  const groups = [["btech", "be", "btechbe", "bachelorofengineering", "bacheloroftechnology"], ["mtech", "me", "mtechme"], ["mca"], ["bca"], ["bsc"], ["msc"]];
  return groups.some((g) => g.some((x) => p === x || p.startsWith(x)) && g.some((x) => r.includes(x)));
}

/**
 * Deterministic eligibility. Never guesses: anything the JD or profile doesn't state is "unknown",
 * which makes the overall result "needs_info" rather than a mismatch.
 */
export function evaluateEligibility(profile: Profile, job: JobStructured): EligibilityResult {
  const checks: EligibilityCheck[] = [];
  const edu = profile.education;

  if (job.batches?.length) {
    const req = job.batches.join("/");
    if (edu.batch == null) checks.push({ key: "batch", label: "Graduation batch", status: "unknown", detail: `Requires ${req} batch. Add your graduation year.`, hard: true });
    else if (job.batches.includes(edu.batch)) checks.push({ key: "batch", label: "Graduation batch", status: "pass", detail: `Requires ${req} batch; yours is ${edu.batch}.`, hard: true });
    else checks.push({ key: "batch", label: "Graduation batch", status: "fail", detail: `Requires ${req} batch; yours is ${edu.batch}.`, hard: true });
  }

  if (job.experienceYears) {
    const { min, max } = job.experienceYears;
    const have = profile.experienceMonths / 12;
    const range = max === 0 ? "no prior experience" : max == null ? `${min}+ years` : `${min}–${max} years`;
    const haveTxt = have < 1 ? `${profile.experienceMonths} months` : `${have.toFixed(1)} years`;
    if (have + 0.25 >= min) {
      const over = max != null && have > max + 0.5;
      checks.push({ key: "experience", label: "Experience", status: over ? "fail" : "pass", detail: `Asks for ${range}; you have ${haveTxt}.`, hard: false });
    } else {
      checks.push({ key: "experience", label: "Experience", status: "fail", detail: `Asks for ${range}; you have ${haveTxt}.`, hard: min >= 2 });
    }
  }

  if (job.degrees?.length) {
    const req = job.degrees.join(", ");
    if (!edu.degree) checks.push({ key: "degree", label: "Degree", status: "unknown", detail: `Requires ${req}. Add your degree.`, hard: true });
    else {
      const ok = job.degrees.some((d) => sameDegree(edu.degree!, d));
      checks.push({ key: "degree", label: "Degree", status: ok ? "pass" : "fail", detail: `Requires ${req}; yours is ${edu.degree}.`, hard: true });
    }
  }

  if (job.branches?.length) {
    const req = job.branches.join(", ");
    if (!edu.branch) checks.push({ key: "branch", label: "Branch", status: "unknown", detail: `Open to ${req}. Add your branch.`, hard: true });
    else {
      const ok = job.branches.some((b) => sameBranch(edu.branch!, b));
      checks.push({ key: "branch", label: "Branch", status: ok ? "pass" : "fail", detail: `Open to ${req}; yours is ${edu.branch}.`, hard: true });
    }
  }

  if (job.minCgpa) {
    const req = fmtGrade(job.minCgpa);
    if (!edu.cgpa) checks.push({ key: "cgpa", label: "CGPA", status: "unknown", detail: `Requires ${req} or above. Add your CGPA.`, hard: true });
    else {
      let pass: boolean;
      let note = "";
      if (edu.cgpa.scale === job.minCgpa.scale) pass = edu.cgpa.value >= job.minCgpa.value;
      else {
        pass = toPercent(edu.cgpa) >= toPercent(job.minCgpa);
        note = " (converted approximately; check the company's conversion rule)";
      }
      checks.push({ key: "cgpa", label: "CGPA", status: pass ? "pass" : "fail", detail: `Requires ${req}; yours is ${fmtGrade(edu.cgpa)}${note}.`, hard: true });
    }
  }

  if (job.maxActiveBacklogs != null) {
    const req = job.maxActiveBacklogs === 0 ? "No active backlogs" : `At most ${job.maxActiveBacklogs} active backlogs`;
    if (edu.activeBacklogs == null) checks.push({ key: "backlogs", label: "Backlogs", status: "unknown", detail: `${req}. Add your active backlogs.`, hard: true });
    else {
      const ok = edu.activeBacklogs <= job.maxActiveBacklogs;
      checks.push({ key: "backlogs", label: "Backlogs", status: ok ? "pass" : "fail", detail: `${req}; you have ${edu.activeBacklogs}.`, hard: true });
    }
  }

  if (job.requiresForeignWorkAuth) {
    checks.push({ key: "work_auth", label: "Work authorization", status: "fail", detail: "Needs work authorization outside India (e.g. US/UK/EU).", hard: true });
  }

  if (job.level === "not_fresher") {
    checks.push({ key: "level", label: "Level", status: "fail", detail: "This is a senior role, not an entry-level one.", hard: false });
  }

  const hardFail = checks.some((c) => c.hard && c.status === "fail");
  const unknown = checks.some((c) => c.status === "unknown");
  // Soft failures (e.g. slightly short on experience) don't block; they show as warnings and lower the score.
  const overall: Eligibility = hardFail ? "mismatch" : unknown ? "needs_info" : "eligible";
  return { overall, checks };
}
