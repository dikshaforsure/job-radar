# Job Radar: phased build plan


## Status
- Phase 0: done (`b57af90`).
- Phase 1: done. Contract and decisions in `docs/PHASE1.md`, ADRs 0005 to 0008.
- Phase 2: done in code (`docs/PHASE2.md`, ADRs 0009 to 0012, `docs/load-test.md`). Left for production: real deploy, Groq fallback and eval-based model routing, OpenTelemetry, PostHog flags, WAL-G backups, launch.

## Context
**The problem:**
- Freshers apply blind. JDs say "freshers" with no batch year.
- They find jobs late.
- They get ghosted, and never know whether an application was read, is stuck, or the seat was filled.

**Research:**
- **Ghosting is real and rising.** Surveys put employer ghosting at about 48–90%.
- **"The ATS auto-rejected me" is mostly a myth.** Volume is the cause.
- **AI interviews are crowded and disliked.**
- **Mass auto-apply makes the volume problem worse** and gets accounts banned.

**Product:** **Job Radar**, a web app plus a Chrome extension plus a Telegram bot. It:
- watches official company job feeds,
- turns each JD into clear eligibility,
- ranks fresh matches for you,
- tailors a truthful, humanized resume,
- fills the official apply form (**you click Submit**),
- tracks every application, flagging ghosting or filled seats.

It needs no recruiters. It is also your portfolio project for full-stack AI SWE roles.

**Constraints:** React + Node/TypeScript, free tiers until real traffic, solo, 30+ hrs/week.

**Deliberately excluded:**
- AI interviews,
- server-side auto-submit bots,
- CAPTCHA solving, portal account creation, storing portal passwords,
- LinkedIn, Naukri or WhatsApp automation,
- email open-tracking pixels,
- "AI watermark removal",
- a recruiter side (except an optional "claim your company page" later).

## Phase overview
| Phase | Goal | Length | Ends with |
|---|---|---|---|
| **0: Core loop** | The best working version, fast. Spend AI tokens freely: Claude Code builds with parallel help, and the app uses the stronger model while volume is low | ~2 weeks | You and 10–20 classmates use it daily; launch to your college |
| **1: Full feature set** | Secondary features on top of the core: extension, Telegram, email tracking, tailored resume, Humanizer | ~5 weeks | A complete product with real users and usage numbers |
| **2: Production grade** | Scalable, secure, observable; every feature plus extras; fully unit-, integration-, E2E- and load-tested | ~5 weeks | Production launch (Peerlist / Product Hunt) with a portfolio-ready README, video and blog posts |

---

## Stack (fixed from Phase 0)
| Layer | Choice |
|---|---|
| Web | React + Vite + TypeScript, Tailwind + shadcn/ui, TanStack Query, React Hook Form + Zod, React Router. Hosted on Cloudflare Pages |
| API + workers | Node 22 + Express + TypeScript, Zod, pino; pg-boss for jobs and cron. Hosted on an **Oracle Cloud A1 VM** (Docker Compose; see Deployment) |
| Data | Self-hosted **Postgres 16 + pgvector + pg_trgm** on the VM; Drizzle ORM + migrations |
| Auth | **Better Auth** (Google sign-in + email, sessions stored in Postgres) |
| Files | Cloudflare R2 (resumes, generated PDFs) |
| AI | Gemini via one `runAiTask(task, input, zodSchema)`, logged to `ai_runs`. P0 uses the stronger Flash model for quality; P2 sends each task to the cheapest model that passes its evals. Groq as fallback |
| Email | Resend (outbound alerts); Cloudflare Email Routing + Worker (inbound, P1) |
| Other | Telegram Bot API (P1), Chrome MV3 extension (P1), PostHog, Sentry |
| Testing | Vitest, Playwright, k6 |

### Monorepo (pnpm workspaces)
```
apps/web            React app (also the PWA)
apps/api            Express API + pg-boss workers
                    modules/{auth,profile,companies,ingest,extract,match,fitcheck,tailor,outreach,
                             board,inbound,telegram,resolver,index,notify,admin}
apps/extension      Chrome MV3 (P1)
apps/email-worker   Cloudflare Email Worker (P1)
packages/shared     Zod schemas, eligibility engine, scoring, status rules (pure functions)
packages/ats        Adapters: greenhouse, lever, ashby (P0); workable, smartrecruiters (P2)
packages/style      Humanizer (vendored MIT SKILL.md), condensed prompt, lint, fact-lock (P1)
docs/adr            Architecture decision records
```

### Core tables
- `users`, `profiles` (batch, degree, branch, cgpa+scale, backlogs, skills, projects jsonb, preferences, profile_version)
- `companies` (ats_type, board_token, poll_interval, etag, last_fetched_at, failure_count)
- `jobs` (company_id, external_id unique per company, url, title, raw_hash, structured jsonb, flags, first_seen_at, closed_at)
- `matches` (user_id, job_id, eligibility, score, reasons jsonb, notified_at)
- `interactions` (save / apply / dismiss + reason)
- `applications` (user_id, job_id or external fields, status, resume_version_id, link_token, applied_at, last_signal_at)
- `application_events` (append-only)
- `ai_runs`, `flags`, `reports`
- Added in P1/P2: `resume_versions`, `answer_bank`, `inbound_emails`, `telegram_sources`, `outreach_drafts`, `reminders`, `byok_keys`, `company_stats`

## Deployment: Oracle Cloud Always Free (A1, Mumbai or Hyderabad)
```
Users → Cloudflare (DNS, CDN, free WAF) ─► Cloudflare Pages (web app; stays up if the VM is down)
                 └─ Cloudflare Tunnel (no inbound ports open) ─► Oracle A1 VM, 4 OCPU / 24 GB, arm64
                      ├─ caddy (routing, compression, health checks)
                      ├─ api ×2   (Express; rolling restarts)
                      ├─ worker ×1–2 (pg-boss: ingest, extract, match fan-out, alerts, inbound mail)
                      ├─ postgres 16 + pgvector (internal Docker network only, about 6 GB shared_buffers)
                      └─ grafana-alloy (logs, metrics, traces → Grafana Cloud free)
Files → R2 · Outbound mail → Resend · Inbound mail → Cloudflare Email Routing → Worker → tunnel
```
- **Account:** upgrade to Pay-As-You-Go (keeps the free allowance, easier to get ARM capacity, avoids idle reclaim) with a ₹1 budget alert. Check Oracle's current Always Free terms.
- **Hardening:**
  - SSH keys only, no root login, unattended-upgrades, fail2ban; SSH via Tailscale.
  - Oracle images ship their own iptables rules, and **Docker bypasses ufw**, so never publish the Postgres port.
  - Non-root containers; secrets in a root-only `.env` or encrypted with sops/age.
  - Least-privilege DB role for the API.
- **Backups:**
  - WAL-G (continuous, point-in-time) + nightly `pg_dump` → **R2 offsite**,
  - a monthly restore drill with a runbook.
  - Offsite copies mean losing the Oracle account isn't fatal.
- **Rebuildable server:** cloud-init/bootstrap script + `docker-compose.yml` in the repo; a fresh VM is running in about 30 min.
- **CI/CD:** GitHub Actions → tests → **arm64** image (buildx) → GHCR → SSH → `drizzle migrate` (expand/contract) → `docker compose pull && up -d`, with rolling API restarts behind health checks. Roll back by redeploying the previous tag.
- **Monitoring:**
  - `/metrics` (prom-client: queue depth and age, ingestion freshness, AI spend),
  - Sentry,
  - **an uptime check that runs off the server** (Better Stack / UptimeRobot).
- **Live updates:** Postgres LISTEN/NOTIFY fans out board changes to both API copies, which stream them over SSE.
- **To grow:** split the free allowance into a DB VM and an app VM, then move to a managed Postgres when revenue or load justifies it.

## India job coverage engine
**North-star metric:** *eligible, fresh (< 7 days) India jobs per active user per week.* Target ≥ 15. Show it on the admin dashboard.

### Sources, all legitimate, labelled by trust
| # | Source | Trust label | Phase |
|---|---|---|---|
| 1 | Public ATS feeds: Greenhouse, Lever, Ashby (then SmartRecruiters, Workable), filtered to India or remote-from-India | Official | P0 |
| 2 | **schema.org `JobPosting` JSON-LD** from company career pages (published for Google Jobs). Found via sitemaps. Covers Indian startups and mid-size companies on custom or Indian ATS pages | Official | P0 |
| 3 | **Career-page discovery:** given a company domain → find the careers page → detect the platform from embeds and links (Greenhouse, Lever, Ashby, Darwinbox, Keka, Zoho Recruit, Workday…) → pick an adapter, or fall back to JSON-LD. Adapters for Indian ATS platforms only where public endpoints exist and the terms allow | Official | P0 discovery, P1 Indian ATS adapters |
| 4 | **Seed company list for India:** product startups, MNC India offices, GCCs (global capability centres), plus users adding companies by URL | — | P0 |
| 5 | **Mass-fresher drive tracker:** IT services and large recruiters' fresher programs (registration windows, exam dates, eligibility), entered by admin or community and always linked to the official page | Verified by admin | P1 |
| 6 | **Licensed aggregator APIs** with India coverage (e.g. Adzuna, Careerjet, Jooble). Check each one's terms, India coverage and attribution rules first | Partner | P1 |
| 7 | **Community sharing** (paste, PWA share, Telegram forward). Once it passes link verification and the scam filter, a shared job becomes visible to everyone, so each user who shares helps all the others | Community, verified link | P1 |

Never: scraping LinkedIn, Naukri, Indeed or WhatsApp.

### Normalization (makes jobs comparable)
- **One record per job across sources:** match on canonical URL first, otherwise company + normalized title + location + a near-duplicate check on the JD text (MinHash). Keep every source and show the most official link.
- **India location gazetteer:**
  - Bengaluru/Bangalore, Gurugram/Gurgaon, Delhi NCR, Noida, Pune, Hyderabad, Chennai, Mumbai, Kolkata, Ahmedabad, Kochi…;
  - "Remote – India" vs remote with no country stated;
  - **flag "Remote" jobs that actually require US/EU work authorization.**
- **Experience level:** rules + AI → Intern / New grad (0–1) / Junior (1–2) / Not fresher. Catch "Graduate", "SDE-1", "Associate", "Trainee", "2025 batch", "0–2 yrs".
- **Pay normalization:** stipend per month, CTC in LPA (fixed vs variable), USD→INR only when stated.

### Profile-based matching (two stages)
1. **Candidate generation (SQL):**
   - India or acceptable location,
   - level fits,
   - batch, degree and CGPA not a hard mismatch,
   - skill overlap via GIN index **OR** pgvector similarity between the profile embedding and the JD embedding (Gemini embeddings; now worth it with thousands of jobs).
2. **Ranking:**
   - must-have skill coverage, weighted by evidence (claimed 0.5 / project 0.8 / GitHub-verified 1.0),
   - plus related-skill partial credit from the taxonomy (React ↔ Next.js),
   - plus role / location / pay preference fit, freshness and deadline urgency,
   - plus learned affinity from save / apply / dismiss, with **interview outcomes from email tracking as the strongest signal**.
3. **Profile enrichment:** GitHub (public repos → languages and topics → evidence), project stacks, and the skills you confirmed. The onboarding quiz covers cold start.
4. **Buckets, not one list:**
   - **Strong match**,
   - **Stretch** (one must-have missing, with a gap tip and a link to the fit check),
   - **Drives and deadlines** (mass-fresher programs closing soon).
5. **Diversity:** at most 2 jobs per company in the top 10. "Students with similar profiles also saved…" uses aggregated data only.

---

## Phase 0: Core loop (~2 weeks)
**Goal:** discover → understand → decide → track. Fully working and deployed.

### Features
1. **Sign-in and profile:**
   - Google sign-in.
   - Upload a resume PDF → AI extracts the profile → **you confirm every field** (batch, degree, branch, CGPA, backlogs, skills, projects with links).
   - Preferences: roles, locations, mode, job type, minimum pay.
2. **Radar ingestion:**
   - Greenhouse, Lever and Ashby adapters, seeded with about 150 companies that hire freshers or interns in India.
   - Hourly pg-boss fetch; upsert on `(company, external_id)`; set `closed_at` when a posting disappears.
3. **Clear JD:**
   - rules first (batch years, "0–2 yrs", LPA/CTC regex), then AI into structured fields,
   - an ambiguity flag per field,
   - extracted once per job and cached by `raw_hash`.
4. **Eligibility engine** in `packages/shared`: per requirement ✓ / ✗ / "add info", pure and unit-tested.
5. **Match feed:**
   - score = must-have skill coverage (evidence-weighted) + role + location + pay + freshness, with the top 3 reasons,
   - filters: batch, type, location/mode, pay, skills, fresh-only, eligible-only,
   - a "Fresh <24 h" badge.
6. **Paste an apply link:**
   - a basic resolver detects the ATS from the URL, fetches the JD and adds it to the feed,
   - **SSRF-safe from day one.**
7. **Fit check:** grounded strengths and gaps for one job. Each claim quotes its source; unsupported claims are dropped.
8. **Application board:**
   - "Mark applied" from a job, or add an external application by hand,
   - columns: Saved / Applied / Interview / Offer / Rejected,
   - automatic flags: **Likely ghosted** (no update for N days) and **Posting closed: likely filled**.
9. **Email digest** of fresh strong matches (Resend).

### Phase 0 minimum standards (not deferred)
- Zod validation at every API boundary.
- Better Auth sessions checked on every route; every query scoped to the user; Postgres reachable only on the internal Docker network.
- **Day-1 supply check:** pull all postings from the seed companies plus JSON-LD career pages, then count active India fresher/intern roles. If there are fewer than about 300, widen sources before building the UI.
- SSRF guard; sanitized JD HTML.
- Idempotent upserts and apply.
- Per-user AI daily cap plus a global spend cap.
- Sentry plus pino request IDs.
- Unit tests for eligibility, scoring and status rules.
- CI: lint, typecheck, test, build.

### How it gets built fast
- Claude Code scaffolds the monorepo first. Then it builds the independent pieces in parallel, because they touch separate files: ATS adapters, eligibility engine, web UI shell, resume extraction.
- Prompts and evals are written alongside the code.

### Exit criteria
- The live URL works end to end: sign up → upload resume → see eligible fresh jobs → fit check → mark applied → ghost flag appears after N days (tested with a fake clock).
- You use it for your own job search; 10–20 classmates sign up.

---

## Phase 1: Full feature set (~5 weeks)
| Week | Feature | Details |
|---|---|---|
| 3 | **Tailored resume + Humanizer** | `packages/style`: vendored Humanizer (MIT, keep license), condensed prompt, code-based lint (stock words, "not X but Y", dashes, sales words, chatbot residue), rewrite only when the lint fails. **Fact-lock**: numbers, dates, names, skills and quotes must match the original; the skill's "add a known fact" rule is disabled. Optional voice sample. Diff + approve, then an ATS-friendly PDF export |
| 3 | **Learning feed** | Save, apply and "not interested because…" adjust per-user weights (30-day half-life) |
| 4 | **Answer bank + Apply Queue** | Reusable answers (notice period, relocation, links, "why this company" drafts). "I want to apply" → tailored resume + drafted answers → queue |
| 4–5 | **Chrome extension (MV3)** | Autofill adapters for Greenhouse, Lever, Ashby and **Google Forms**, plus a generic label-matching filler. Uploads the PDF; highlights uncertain fields; **never fills sensitive questions; never clicks Submit**; detects the confirmation page → `applied` event + resume version. Permissions limited to ATS domains |
| 5 | **Telegram** | A bot for alerts; forward any post to the bot → resolver → queue with an eligibility reply. A curated public-channel reader (admin-added bot preferred; otherwise GramJS read-only at polite rates). **Scam filter**: fee or training requests, course-sales links, domains that don't match the company, repost counts |
| 5 | **Share target** | The PWA registers as a Web Share Target, so Android users can share from WhatsApp or Telegram → Job Radar. iOS: paste |
| 6 | **Inbound email tracking** | A per-user forwarding address (Cloudflare Email Routing → Worker → HMAC-signed POST). Classifier: rules for known ATS senders first, then AI. Match to an application → move the card, with evidence shown. Email bodies deleted after 30 days |
| 6 | **Tracked resume links** | `/r/<token>` per application logs real views |
| 7 | **Outreach drafts + reminders** | An email, LinkedIn note or referral request, Humanizer-styled; Copy / Gmail compose link; follow-ups on day 5 and day 10 |
| 7 | **Public growth pages** | A no-login "Paste a JD → clear eligibility" page (rate-limited per IP); public fresh-jobs pages per batch, role and city; PostHog funnels |

### Phase 1 tests
- Adapter fixture tests for each ATS and for Google Forms.
- Extension Playwright tests on saved form pages (all mapped fields filled, sensitive fields untouched, Submit never clicked).
- Classifier precision and recall on about 60 emails.
- Humanizer evals (the skill's `tests/edits.md` + 30 own cases): lint pass ≥ 95% after at most one rewrite, fact-lock 100%.
- Scam-filter cases.

### Exit criteria
- One real application goes link → tailored resume → autofilled form → Submit → board updated automatically → rejection email forwarded → card moves.
- At least 100 users, and a weekly-active number you can quote.

---

## Phase 2: Production grade, scalable and secure (~5 weeks)

### 2a. Remaining features and suggested extras
| Feature | Why |
|---|---|
| **Employer Responsiveness Index** | Public company pages: reply rate, median days to first reply, ghost rate. Only from inbox-confirmed outcomes, shown at ≥ 10 applications from ≥ 5 users. Your most shareable feature |
| **Optional BYOK** | Encrypted at rest with envelope encryption (per-user data key, master key in Secret Manager / KMS); never logged; revoke in one click; free-tier data-use warning |
| **More apply targets** | Workable and SmartRecruiters adapters; Workday filled in a tab you're already logged into; email-apply posts (drafted email + PDF download) |
| *Extra:* **Fresher Market Insights** | A weekly public page built from ingested jobs: most-demanded skills, CTC and stipend ranges, batches being hired, ghost-rate leaders. Good for SEO, and a data-engineering talking point |
| *Extra:* **Alumni referral board** | Opt-in: users list where they now work and accept referral requests from batchmates, with rate limits and a report button |
| *Extra:* **Deadline calendar** | .ics feed of application deadlines, follow-ups and interviews |
| *Extra:* **JD-based interview prep pack** | Topics and likely questions drawn only from the JD and stages. Humanizer-styled, grounded |

### 2b. Scalability
- **Adaptive polling:** busy companies every 30 min, quiet ones every 6 h, with jitter and a per-host concurrency limit. ETag / content-hash conditional fetch.
- **Fan-out on ingest:** one SQL query using GIN indexes (batch, location, skills) finds the users a job could match. Score only those; batch the notifications.
- **Caching layers:**
  - an AI result cache keyed by `hash(text + promptVersion + model)`,
  - CDN stale-while-revalidate for public pages,
  - a precomputed `matches` table,
  - TanStack Query on the client.
  - Redis (Upstash) only if measurements call for it.
- **Queues:**
  - a transactional outbox (pg-boss jobs inserted in the same transaction),
  - per-queue concurrency caps matched to provider rate limits,
  - exponential backoff with jitter, a dead-letter queue with an admin requeue view.
- **AI cost routing:** each task goes to the cheapest model that passes its eval threshold; prompt-prefix caching; a circuit breaker → Groq fallback.
- **Search:** Postgres full-text + pg_trgm; pgvector for semantic skill match once there are more than 2,000 active jobs.
- **Hosting:** stays on the Oracle A1 VM. Split into DB and app VMs when CPU sits above 60% or memory is under pressure; managed Postgres only when revenue or load justifies it.
- **Offline/sync:**
  - the PWA service worker caches the app shell, last feed and board for offline reading,
  - an IndexedDB outbox replays small writes with idempotency keys (per-field last-write-wins),
  - web, extension and bot sync through `profile_version` / `board_version` plus SSE "changed" events.

### 2c. Security
- A threat-model document (STRIDE) covering the API, extension, link resolver, inbound email, Telegram webhook and BYOK.
- Untrusted text goes to the model in delimited data blocks; instructions inside it are ignored (prompt-injection fixtures in CI).
- SSRF hardening:
  - re-check the IP after DNS resolution and on every redirect,
  - block private, loopback, link-local and metadata IPs,
  - size and time caps.
- Strict CSP; sanitized HTML; signed webhooks (HMAC, Telegram secret token); extension message validation.
- Rate limits: per IP on public endpoints, per user on AI, per provider outbound.
- Secrets in Secret Manager; Dependabot + CodeQL (free for public repos); OWASP ZAP baseline scan in CI.
- Privacy: data export and delete, retention jobs (email bodies 30 days), a privacy policy, DPDP-aligned consent text.

### 2d. Observability and operations
- Logs: pino JSON with request and job IDs. Errors: Sentry across web, API and extension. Traces: OpenTelemetry auto-instrumentation → Grafana Cloud free.
- **Dashboards:** ingestion freshness, queue age and DLQ size, AI cost / latency / validity / lint pass, feed latency, sign-ups and weekly actives.
- **SLOs:**
  - 95% of companies checked within 90 min,
  - feed P95 < 300 ms,
  - alert sent < 15 min after a job is first seen,
  - AI schema validity ≥ 99%,
  - 99.5% monthly uptime.
- **Alerts:** queue age > 15 min, DLQ growth, AI spend > 80% of the cap, error rate > 2%, an ingestion host failing repeatedly.
- Feature flags and kill switches per AI feature (PostHog flags).
- Runbooks for: provider outage, ATS format change, cost spike, restore from backup.

### 2e. Testing: full pyramid
| Level | Scope | Target |
|---|---|---|
| Unit (Vitest) | Eligibility, scoring, status rules, resolver, lint, fact-lock, scam filter, adapters' normalizers | ≥ 90% line coverage on `packages/*`, 100% of eligibility and status tables |
| Contract | Recorded responses for every ATS feed and form page | Normalized output unchanged; format drift detected |
| Integration | API + real Postgres (Testcontainers or Supabase local) | Tenant isolation, idempotency, outbox, retries, cost caps, kill switches |
| AI evals | About 40 JDs (field accuracy), fit check (0 ungrounded claims), Humanizer (lint + fact-lock), classifier (precision/recall), injection fixtures | Run in CI with mocks; live weekly; results published in the README |
| E2E (Playwright) | Web + extension + mocked Telegram and email: full journey | Green on every PR, run against a staging deploy |
| Load (k6) | Feed, apply-queue, public pages; ingestion of 5,000 companies; 10k queued AI jobs | Feed P95 < 300 ms at 200 RPS; no queue starvation; numbers in the README |
| Resilience | Kill a worker mid-job, AI provider 500s, ATS 429s, DB failover | No duplicate effects; circuit breaker and fallback work |
| Security | ZAP baseline, SSRF/XSS suites, dependency scan | No high findings open |

### 2f. Launch and portfolio
- Production launch: Peerlist, Product Hunt, r/developersIndia, college channels.
- README:
  - architecture diagram and HLD decisions (fan-out, adaptive polling, outbox, caching, offline sync),
  - SLO and load-test numbers,
  - eval results,
  - live usage metrics.
- 5–8 ADRs.
- A 2-minute video; 2–3 blog posts ("Stopping an LLM from inventing resume claims", "Polling 5,000 career pages politely", "Autofilling forms without auto-submitting").

### Exit criteria
- Every SLO is met in a load test.
- All test suites are green in CI.
- The security scan has no high findings.
- Real users and the Responsiveness Index are live.
- The README numbers come from production.

---

## Before coding starts
- Create a real project folder and Git repo, not the app's temporary session folder. Add a CLAUDE.md with the git identity rule from your original doc (verify the `dikshaforsure` account before pushing).
- Accounts: Oracle Cloud (A1 VM), Cloudflare (Pages, Tunnel, R2, DNS), a **domain in P0** (about ₹800/year; the tunnel needs it), Google Cloud OAuth client (Google sign-in), Google AI Studio (Gemini key), Resend, Sentry, PostHog, Grafana Cloud, and a Telegram bot (P1).
- Keep secrets in `.env` (gitignored) and an `.env.example` with placeholders.
