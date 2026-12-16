/**
 * Canonical skill taxonomy for fresher tech roles. Each entry lists aliases (matched
 * case-insensitively as whole words) and related skills that earn partial credit.
 */
interface SkillDef {
  aliases: string[];
  related?: string[];
}

export const SKILLS: Record<string, SkillDef> = {
  JavaScript: { aliases: ["javascript", "js", "ecmascript", "es6"], related: ["TypeScript"] },
  TypeScript: { aliases: ["typescript", "ts"], related: ["JavaScript"] },
  Python: { aliases: ["python", "python3"] },
  Java: { aliases: ["java", "core java", "j2ee"], related: ["Kotlin", "Spring"] },
  "C++": { aliases: ["c++", "cpp"], related: ["C"] },
  C: { aliases: ["c programming", "c language"], related: ["C++"] },
  "C#": { aliases: ["c#", "csharp", ".net", "dotnet", "asp.net"] },
  Go: { aliases: ["golang", "go lang"] },
  Rust: { aliases: ["rust"] },
  Kotlin: { aliases: ["kotlin"], related: ["Java", "Android"] },
  Swift: { aliases: ["swift"], related: ["iOS"] },
  Dart: { aliases: ["dart"], related: ["Flutter"] },
  PHP: { aliases: ["php", "laravel"] },
  Ruby: { aliases: ["ruby", "rails", "ruby on rails"] },
  Scala: { aliases: ["scala"], related: ["Java", "Spark"] },
  SQL: { aliases: ["sql", "rdbms", "relational databases"], related: ["PostgreSQL", "MySQL"] },
  PostgreSQL: { aliases: ["postgresql", "postgres"], related: ["SQL", "MySQL"] },
  MySQL: { aliases: ["mysql"], related: ["SQL", "PostgreSQL"] },
  MongoDB: { aliases: ["mongodb", "mongo"], related: ["NoSQL"] },
  NoSQL: { aliases: ["nosql"], related: ["MongoDB", "Redis"] },
  Redis: { aliases: ["redis"] },
  React: { aliases: ["react", "react.js", "reactjs"], related: ["Next.js", "React Native"] },
  "Next.js": { aliases: ["next.js", "nextjs"], related: ["React"] },
  Angular: { aliases: ["angular", "angularjs"], related: ["TypeScript"] },
  Vue: { aliases: ["vue", "vue.js", "vuejs"], related: ["React"] },
  "Node.js": { aliases: ["node.js", "nodejs", "node"], related: ["Express", "JavaScript"] },
  Express: { aliases: ["express", "express.js", "expressjs"], related: ["Node.js"] },
  NestJS: { aliases: ["nestjs", "nest.js"], related: ["Node.js", "TypeScript"] },
  Django: { aliases: ["django"], related: ["Python", "Flask", "FastAPI"] },
  Flask: { aliases: ["flask"], related: ["Python", "Django", "FastAPI"] },
  FastAPI: { aliases: ["fastapi"], related: ["Python", "Flask"] },
  Spring: { aliases: ["spring", "spring boot", "springboot"], related: ["Java"] },
  HTML: { aliases: ["html", "html5"], related: ["CSS"] },
  CSS: { aliases: ["css", "css3", "tailwind", "tailwindcss", "sass", "scss"], related: ["HTML"] },
  "React Native": { aliases: ["react native"], related: ["React", "Android", "iOS"] },
  Flutter: { aliases: ["flutter"], related: ["Dart", "Android", "iOS"] },
  Android: { aliases: ["android"], related: ["Kotlin", "Java"] },
  iOS: { aliases: ["ios"], related: ["Swift"] },
  AWS: { aliases: ["aws", "amazon web services", "ec2", "s3", "lambda"], related: ["GCP", "Azure"] },
  GCP: { aliases: ["gcp", "google cloud"], related: ["AWS", "Azure"] },
  Azure: { aliases: ["azure"], related: ["AWS", "GCP"] },
  Docker: { aliases: ["docker", "containers"], related: ["Kubernetes"] },
  Kubernetes: { aliases: ["kubernetes", "k8s"], related: ["Docker"] },
  Linux: { aliases: ["linux", "unix", "bash", "shell scripting"] },
  Git: { aliases: ["git", "github", "gitlab", "version control"] },
  "CI/CD": { aliases: ["ci/cd", "cicd", "jenkins", "github actions"] },
  REST: { aliases: ["rest", "rest api", "restful", "rest apis", "apis"], related: ["GraphQL"] },
  GraphQL: { aliases: ["graphql"], related: ["REST"] },
  "Data Structures & Algorithms": {
    aliases: ["data structures", "algorithms", "dsa", "data structures and algorithms", "problem solving"],
  },
  OOP: { aliases: ["oop", "oops", "object oriented programming", "object-oriented"] },
  "System Design": { aliases: ["system design", "distributed systems", "low level design", "lld", "hld"] },
  "Operating Systems": { aliases: ["operating systems", "os concepts"] },
  "Computer Networks": { aliases: ["computer networks", "networking", "tcp/ip"] },
  DBMS: { aliases: ["dbms", "database management"], related: ["SQL"] },
  "Machine Learning": {
    aliases: ["machine learning", "ml", "scikit-learn", "sklearn"],
    related: ["Deep Learning", "Python"],
  },
  "Deep Learning": { aliases: ["deep learning", "pytorch", "tensorflow", "keras", "neural networks"], related: ["Machine Learning"] },
  LLMs: { aliases: ["llm", "llms", "generative ai", "genai", "langchain", "rag", "prompt engineering"], related: ["Machine Learning"] },
  "Data Analysis": { aliases: ["data analysis", "pandas", "numpy", "excel", "power bi", "tableau"], related: ["Python", "SQL"] },
  Spark: { aliases: ["spark", "pyspark", "apache spark"], related: ["Scala", "Python"] },
  Testing: { aliases: ["testing", "unit testing", "jest", "pytest", "junit", "selenium", "cypress", "playwright"] },
  Microservices: { aliases: ["microservices", "micro-services"], related: ["System Design"] },
  Kafka: { aliases: ["kafka"], related: ["Microservices"] },
};

const aliasIndex = new Map<string, string>();
for (const [canonical, def] of Object.entries(SKILLS)) {
  aliasIndex.set(canonical.toLowerCase(), canonical);
  for (const a of def.aliases) aliasIndex.set(a.toLowerCase(), canonical);
}

/** Map a free-text skill to its canonical name, or return the trimmed input if unknown. */
export function normalizeSkill(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return aliasIndex.get(key) ?? raw.trim();
}

export function relatedSkills(canonical: string): string[] {
  return SKILLS[canonical]?.related ?? [];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Short aliases that also appear as ordinary words; only match them in skill-ish contexts.
const AMBIGUOUS = new Set(["go", "c", "rest", "node", "ts", "js", "ml", "ios", "apis", "express", "spring", "swift", "spark", "testing", "networking", "excel", "containers"]);

/** Find canonical skills mentioned anywhere in free text (e.g. a JD or project description). */
export function findSkillsInText(text: string): string[] {
  const found = new Set<string>();
  const lower = ` ${text.toLowerCase()} `;
  for (const [alias, canonical] of aliasIndex) {
    if (AMBIGUOUS.has(alias)) continue;
    // Word-ish boundaries that tolerate symbols like c++, c#, .net, node.js
    const re = new RegExp(`(^|[^a-z0-9+#])${escapeRe(alias)}(?=$|[^a-z0-9+#])`, "i");
    if (re.test(lower)) found.add(canonical);
  }
  return [...found].sort();
}
