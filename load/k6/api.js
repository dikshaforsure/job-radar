// k6 load test for CI: the feed SLO (P95 < 300 ms) at a steady 200 requests per second, plus the
// public pages. Run: k6 run -e BASE=http://localhost:4000 load/k6/api.js
import http from "k6/http";
import { check } from "k6";

const BASE = __ENV.BASE || "http://localhost:4000";
const ORIGIN = __ENV.ORIGIN || "http://localhost:5173";
const RATE = Number(__ENV.RATE || 200);

export const options = {
  scenarios: {
    feed: { executor: "constant-arrival-rate", rate: RATE, timeUnit: "1s", duration: __ENV.DURATION || "30s", preAllocatedVUs: 50, maxVUs: 200, exec: "feed" },
    public: { executor: "constant-arrival-rate", rate: Math.round(RATE / 2), timeUnit: "1s", duration: __ENV.DURATION || "30s", preAllocatedVUs: 20, maxVUs: 100, exec: "publicPages" },
  },
  thresholds: {
    "http_req_duration{scenario:feed}": ["p(95)<300"],
    "http_req_duration{scenario:public}": ["p(95)<300"],
    http_req_failed: ["rate<0.01"],
  },
};

const PROFILE = {
  fullName: "Load Test",
  education: { degree: "B.Tech", branch: "CSE", institution: "Load Institute", batch: 2026, cgpa: { value: 8, scale: 10 }, activeBacklogs: 0 },
  skills: ["Python", "SQL", "React", "Node.js", "Java"].map((name) => ({ name, evidence: "project" })),
  projects: [],
  experienceMonths: 0,
  githubUsername: null,
  preferences: { roles: [], locations: ["Bengaluru"], modes: [], jobTypes: ["full_time", "internship"], minStipendMonthly: null, minCtcLpa: null },
};

export function setup() {
  const headers = { "content-type": "application/json", origin: ORIGIN };
  const email = `k6-${Date.now()}@example.test`;
  const res = http.post(`${BASE}/api/auth/sign-up/email`, JSON.stringify({ email, password: `k6-pw-${Date.now()}-x`, name: "k6" }), { headers });
  check(res, { "signed up": (r) => r.status === 200 });
  const cookie = Object.entries(res.cookies).map(([k, v]) => `${k}=${v[0].value}`).join("; ");
  http.put(`${BASE}/api/profile`, JSON.stringify({ profile: PROFILE, version: 0 }), { headers: { ...headers, cookie } });
  return { cookie };
}

export function feed(data) {
  const r = http.get(`${BASE}/api/jobs/feed?bucket=all`, { headers: { cookie: data.cookie } });
  check(r, { "feed 200": (x) => x.status === 200 });
}

const PUBLIC = ["/api/public/jobs", "/api/public/insights", "/api/public/companies"];
export function publicPages() {
  const r = http.get(`${BASE}${PUBLIC[Math.floor(Math.random() * PUBLIC.length)]}`);
  check(r, { "public 200": (x) => x.status === 200 });
}
