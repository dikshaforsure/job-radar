// Local load test: starts its own API on :4200 against the dev database (real job volume), signs up a
// throwaway user, then hammers the hot read paths with autocannon and checks the SLOs.
// Usage: source .tooling/env.sh && pnpm load            (results also written to load/results.json)
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import autocannon from "autocannon";

const PORT = 4200;
const BASE = `http://localhost:${PORT}`;
const ORIGIN = "http://localhost:5173";
const DURATION = Number(process.env.LOAD_SECONDS ?? 20);

const api = spawn("pnpm", ["--filter", "@jobradar/api", "exec", "tsx", "src/server.ts"], {
  env: { ...process.env, PORT: String(PORT), API_RATE_LIMIT: "100000000", LOG_LEVEL: "warn", AI_ENABLED: "false" },
  stdio: ["ignore", "inherit", "inherit"],
  shell: process.platform === "win32",
});
const stop = () => {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(api.pid), "/T", "/F"], { stdio: "ignore" });
  else api.kill("SIGTERM");
};
process.on("exit", stop);

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("API did not start");
}

const PROFILE = {
  fullName: "Load Test",
  education: { degree: "B.Tech", branch: "CSE", institution: "Load Institute", batch: 2026, cgpa: { value: 8, scale: 10 }, activeBacklogs: 0 },
  skills: ["Python", "SQL", "React", "Node.js", "Java", "AWS"].map((name) => ({ name, evidence: "project" })),
  projects: [],
  experienceMonths: 0,
  githubUsername: null,
  preferences: { roles: [], locations: ["Bengaluru"], modes: [], jobTypes: ["full_time", "internship"], minStipendMonthly: null, minCtcLpa: null },
};

async function session() {
  const email = `load-${Date.now()}@example.test`;
  const res = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, password: `load-${Math.random().toString(36).slice(2)}-pw`, name: "Load Test" }),
  });
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!res.ok || !cookie) throw new Error(`sign-up failed: ${res.status}`);
  const put = await fetch(`${BASE}/api/profile`, { method: "PUT", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify({ profile: PROFILE, version: 0 }) });
  if (!put.ok) throw new Error(`profile failed: ${put.status}`);
  return cookie;
}

function run(title, opts) {
  return new Promise((resolve, reject) =>
    autocannon({ url: `${BASE}${opts.path}`, connections: opts.connections ?? 50, duration: DURATION, headers: opts.headers ?? {}, title }, (err, r) => (err ? reject(err) : resolve(r))),
  );
}

await waitUp();
const cookie = await session();
const scenarios = [
  { name: "feed (signed in)", path: "/api/jobs/feed?bucket=all", headers: { cookie }, sloP95Ms: 300 },
  { name: "board (signed in)", path: "/api/applications", headers: { cookie }, sloP95Ms: 300 },
  { name: "public fresh jobs", path: "/api/public/jobs", sloP95Ms: 300 },
  { name: "public insights", path: "/api/public/insights", sloP95Ms: 300 },
];
const results = [];
for (const s of scenarios) {
  const r = await run(s.name, s);
  // autocannon reports p97.5 and p99; p95 sits between p90 and p97.5, so p97.5 is the conservative check.
  const row = { scenario: s.name, rps: Math.round(r.requests.average), p50: r.latency.p50, p90: r.latency.p90, p97_5: r.latency.p97_5, p99: r.latency.p99, errors: r.errors + r.non2xx, sloP95Ms: s.sloP95Ms };
  row.pass = row.p97_5 <= s.sloP95Ms && row.errors === 0;
  results.push(row);
  console.log(`${s.name.padEnd(20)} ${String(row.rps).padStart(6)} req/s  p50 ${row.p50} ms  p97.5 ${row.p97_5} ms  p99 ${row.p99} ms  errors ${row.errors}  ${row.pass ? "PASS" : "FAIL"}`);
}
await fetch(`${BASE}/api/account`, { method: "DELETE", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify({ confirm: "delete my account" }) });
writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), durationSeconds: DURATION, connections: 50, results }, null, 2));
stop();
process.exit(results.every((r) => r.pass) ? 0 : 1);
