import type { JobStructured } from "./schemas.js";

/**
 * Interview prep pack built only from what the JD says. Every item names the JD fact it comes from,
 * so nothing here is a guess about the company's process.
 */
export interface PrepItem {
  topic: string;
  why: string;
  practice: string[];
}

const SKILL_PRACTICE: Record<string, string[]> = {
  "Data Structures & Algorithms": ["Arrays, strings and hashing problems", "Trees and graphs (BFS, DFS)", "Two pointers and sliding window", "Explain time and space complexity out loud"],
  OOP: ["The four pillars with a small example each", "Interface vs abstract class", "Composition over inheritance"],
  "System Design": ["Design a URL shortener at small scale", "Caching and when it goes stale", "SQL vs NoSQL for a given use case"],
  REST: ["Idempotent methods", "Status codes for common cases", "Pagination and versioning"],
  SQL: ["Joins, GROUP BY and HAVING", "Window functions (ROW_NUMBER, RANK)", "Explain an index and when it helps"],
  Java: ["OOP: inheritance vs composition", "Collections: HashMap internals", "Exceptions and checked vs unchecked"],
  Python: ["List and dict comprehensions", "Generators and iterators", "Mutable default arguments"],
  JavaScript: ["Closures and scope", "Promises and async/await", "Event loop order of execution"],
  TypeScript: ["Union and narrowing", "Generics", "type vs interface"],
  React: ["State vs props, lifting state", "useEffect dependencies", "Rendering a list with keys"],
  "Node.js": ["Event loop and non-blocking I/O", "Express middleware order", "Handling errors in async routes"],
  Git: ["Merge vs rebase", "Resolving a conflict", "Writing a clear commit message"],
  Docker: ["Image vs container", "Writing a small Dockerfile", "Volumes and ports"],
  "Operating Systems": ["Process vs thread", "Deadlock conditions", "Paging and virtual memory"],
  DBMS: ["Normalization up to 3NF", "ACID and transactions", "Indexes"],
  "Computer Networks": ["What happens when you type a URL", "TCP vs UDP", "HTTP status codes"],
  "Machine Learning": ["Bias vs variance", "Train/validation/test split", "Precision vs recall"],
  AWS: ["EC2 vs Lambda", "S3 basics", "IAM roles"],
};

const GENERIC = (skill: string) => [`Explain a project where you used ${skill}`, `One common ${skill} mistake and how you'd avoid it`];

export function prepPack(s: JobStructured, opts: { title: string; profileSkills?: string[] }): PrepItem[] {
  const items: PrepItem[] = [];
  const have = new Set((opts.profileSkills ?? []).map((x) => x.toLowerCase()));
  for (const skill of s.mustHaveSkills.slice(0, 8)) {
    items.push({
      topic: skill,
      why: `The JD lists ${skill} as a must-have.${have.has(skill.toLowerCase()) ? "" : " It isn't in your profile yet, so expect to be asked how you'd pick it up."}`,
      practice: SKILL_PRACTICE[skill] ?? GENERIC(skill),
    });
  }
  if (s.level === "intern" || s.level === "new_grad" || /\b(graduate|trainee|fresher|intern)\b/i.test(opts.title)) {
    items.push({
      topic: "Fundamentals round",
      why: `This is an entry-level role (${opts.title}), where screening usually covers core CS.`,
      practice: [...SKILL_PRACTICE["Data Structures & Algorithms"]!.slice(0, 2), SKILL_PRACTICE.DBMS![0]!, SKILL_PRACTICE["Operating Systems"]![0]!],
    });
  }
  if (s.minCgpa || s.batches?.length) {
    items.push({
      topic: "Eligibility documents",
      why: "The JD states academic cut-offs, which are often checked before or during the interview.",
      practice: ["Keep marksheets and your degree or provisional certificate ready", "Know your exact CGPA and backlog history"],
    });
  }
  return items;
}
