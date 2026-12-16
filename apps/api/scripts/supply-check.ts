/**
 * Day-1 supply check: how many active India fresher/intern roles do the public job feeds hold?
 * Probes every candidate slug on Greenhouse, Lever and Ashby (politely, a few at a time),
 * classifies each posting with the shared rules, and writes a report plus the verified boards.
 *
 * Run: pnpm supply-check
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { fetchBoard, type BoardRef, type NormalizedPosting } from "@jobradar/ats";
import { extractJobRules, isIndiaEligible } from "@jobradar/shared";
import { CANDIDATE_SLUGS } from "../src/seed/candidates.js";

const ATS: BoardRef["ats"][] = ["greenhouse", "lever", "ashby"];
const CONCURRENCY = 6;

interface BoardStat {
  ats: BoardRef["ats"];
  token: string;
  company: string;
  total: number;
  india: number;
  indiaFresher: number;
  samples: string[];
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
  }));
}

function classify(p: NormalizedPosting) {
  const s = extractJobRules({ title: p.title, locationText: p.locationText, descriptionText: p.descriptionText });
  const india = isIndiaEligible(s.locations, s.requiresForeignWorkAuth);
  const fresher = s.level === "intern" || s.level === "new_grad" || s.level === "junior";
  return { india, fresher, s };
}

async function main() {
  const slugs = [...new Set(CANDIDATE_SLUGS.map((s) => s.toLowerCase()))];
  const refs: BoardRef[] = slugs.flatMap((token) => ATS.map((ats) => ({ ats, token })));
  const boards: BoardStat[] = [];
  let probed = 0;
  const started = Date.now();

  await pool(refs, CONCURRENCY, async (ref) => {
    const r = await fetchBoard(ref);
    probed++;
    if (probed % 100 === 0) console.log(`  probed ${probed}/${refs.length}…`);
    if (r.status !== "ok" || r.postings.length === 0) return;
    let india = 0;
    let indiaFresher = 0;
    const samples: string[] = [];
    for (const p of r.postings) {
      const c = classify(p);
      if (!c.india) continue;
      india++;
      if (c.fresher) {
        indiaFresher++;
        if (samples.length < 3) samples.push(`${p.title} — ${p.locationText}`);
      }
    }
    boards.push({ ats: ref.ats, token: ref.token, company: r.postings[0]?.companyName ?? ref.token, total: r.postings.length, india, indiaFresher, samples });
  });

  boards.sort((a, b) => b.indiaFresher - a.indiaFresher || b.india - a.india);
  const sum = (k: "total" | "india" | "indiaFresher") => boards.reduce((n, b) => n + b[k], 0);
  const report = {
    ranAt: new Date().toISOString(),
    seconds: Math.round((Date.now() - started) / 1000),
    slugsTried: slugs.length,
    boardsFound: boards.length,
    boardsWithIndiaRoles: boards.filter((b) => b.india > 0).length,
    boardsWithIndiaFresherRoles: boards.filter((b) => b.indiaFresher > 0).length,
    postingsTotal: sum("total"),
    postingsIndia: sum("india"),
    postingsIndiaFresher: sum("indiaFresher"),
    boards,
  };

  mkdirSync("reports", { recursive: true });
  writeFileSync("reports/supply-check.json", JSON.stringify(report, null, 2));
  writeFileSync(
    "src/seed/verified-boards.json",
    JSON.stringify(boards.filter((b) => b.india > 0).map(({ ats, token, company }) => ({ ats, token, company })), null, 2),
  );

  console.log(`\nSupply check (${report.seconds}s)`);
  console.log(`  slugs tried:                    ${report.slugsTried}`);
  console.log(`  boards found:                   ${report.boardsFound}`);
  console.log(`  boards with India roles:        ${report.boardsWithIndiaRoles}`);
  console.log(`  boards with India fresher roles:${report.boardsWithIndiaFresherRoles}`);
  console.log(`  postings total:                 ${report.postingsTotal}`);
  console.log(`  postings open to India:         ${report.postingsIndia}`);
  console.log(`  India fresher/intern/junior:    ${report.postingsIndiaFresher}`);
  console.log(`\nTop boards by India fresher roles:`);
  for (const b of boards.slice(0, 15)) console.log(`  ${b.indiaFresher.toString().padStart(4)} / ${b.india.toString().padStart(4)} India  ${b.ats.padEnd(10)} ${b.token}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
