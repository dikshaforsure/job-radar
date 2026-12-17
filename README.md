# Job Radar

Job Radar is a job tracker for Indian engineering freshers. It reads jobs from companies' own career boards, turns each job description into a clear eligibility check (batch, degree, CGPA, backlogs, skills, location), ranks the jobs that fit a student's profile, and tracks each application through to a reply. Replies are confirmed by the emails the student forwards.

It never applies for anyone. It prepares the application, and the student submits it on the company's own site.

## Why
Freshers in India apply to hundreds of roles through job boards where:
- a posting may be months old,
- the eligibility rules are buried in a PDF,
- and most applications get no reply at all.

Job Radar works from a different set of sources and checks:
- **Sources:** official boards only (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday, Keka, and schema.org data on careers pages). An 800-company directory of Indian employers decides what to read and how often.
- **Rules, not guesses:** eligibility, status flags and scoring are pure, tested functions. AI only helps read messy job descriptions and resumes, and its output is schema-checked and fact-locked to the student's own profile.
- **Evidence:** "Who replies" publishes an employer's reply and ghost rates only from inbox-confirmed outcomes, and only above a threshold that keeps students anonymous.

## What's in it
| Area | Highlights |
|---|---|
| Feed | Strong, stretch and all buckets; an eligibility strip on every card; fresh-in-24h postmarks; filters by type, mode and employer type; "Companies hiring for you" from the directory |
| Apply queue | Tailored resume diff, answer bank, outreach drafts. All are deterministic first, with optional AI that must pass a writing lint and a fact-lock |
| Tracking | A board from saved to offer; status flags (stuck, likely filled, applied late); inbound email classification; Telegram bot; deadline calendar feed |
| Public pages | JD checker, fresh jobs, market insights, "Who's hiring" (company directory), "Who replies" |
| Extension | Chrome MV3 autofill for application forms. It never submits, and leaves sensitive fields alone |
| Admin | Supply health, career-page imports, fresher drives, Telegram sources, scam review, failed jobs, feature switches |

## Architecture
```
apps/web        React 19 + Vite + Tailwind v4, installable PWA (TanStack Query, offline reading)
apps/api        Express 5 API + pg-boss worker, Drizzle on Postgres 17, Better Auth
apps/extension  Chrome MV3 autofill
apps/email-worker  Cloudflare Email Worker: signs and forwards inbound mail to the API
packages/shared Zod schemas, skills taxonomy, India location gazetteer, JD rules, eligibility, scoring
packages/ats    ATS adapters, JSON-LD parser, ATS and platform detection
packages/style  Deterministic resume, answer and outreach drafts; writing lint; fact-lock
deploy/         Dockerfiles, Compose, Caddy, scripts for one Oracle A1 ARM VM
```
- **Ingestion:** pg-boss queues for scanning due boards, fetching each board, and extracting each new job. It uses ETags, per-company poll rates and dead letters with retry. Every outbound fetch goes through an SSRF-safe fetcher that also enforces the never-read list (LinkedIn, Naukri, Indeed, WhatsApp).
- **Live updates:** Postgres LISTEN/NOTIFY → Server-Sent Events to open tabs.
- **Feed performance:** a shared candidate snapshot plus a per-user scored cache, dropped by NOTIFY. Load test (local, one process): signed-in feed 614 req/s at p97.5 151 ms ([docs/load-test.md](docs/load-test.md)).
- **AI:** per-task model routes (Gemini, then Groq), a circuit breaker per provider, schema validation with fall-through, a prompt cache, per-user daily caps, and optional own key (BYOK, AES-256-GCM envelope encryption). Kill switches and percentage rollouts are in Postgres ([ADR 0014](docs/adr/0014-ai-fallback-and-switches.md)).
- **Observability:** Prometheus `/metrics` (queue depth and age, ingest lag, AI calls, cost and breaker state, HTTP latency), structured logs (pino) and SLOs ([docs/slo.md](docs/slo.md)).

Decisions are recorded in [docs/adr](docs/adr). The plan is in [docs/PLAN.md](docs/PLAN.md), and the security model in [docs/security/threat-model.md](docs/security/threat-model.md).

## Tests
- Unit and integration (Vitest): pure rules in `packages/*` with a coverage gate (lines ≥ 90%), and API tests against a real Postgres.
- End to end (Playwright): the web journey from sign-up to a submitted application, and extension autofill on saved form pages.
- Load: autocannon locally, and k6 in CI with a P95 < 300 ms gate.
- CI on every push: typecheck, tests, coverage, e2e, load, CodeQL and ARM64 Docker images. An OWASP ZAP baseline scan runs weekly.

## Run it locally
Requirements: Node 22, pnpm 9, Postgres 17.

```sh
pnpm install
cp .env.example .env          # set DATABASE_URL, BETTER_AUTH_SECRET; AI keys are optional
pnpm db:migrate
pnpm db:seed                  # a starter set of company boards
pnpm db:import-directory      # optional: the 800-company directory (see docs/company-directory.md)
pnpm dev                      # API on :4000, web on :5173
pnpm worker                   # ingestion, in a second terminal
```
Other commands: `pnpm test`, `pnpm typecheck`, `pnpm e2e`, `pnpm load`, `pnpm coverage`.

Without an AI key everything still works: rules read the job descriptions, and the writing features use their deterministic path.

## Deploy
One Oracle Cloud A1 VM runs Caddy, two API copies, the worker and Postgres in Docker Compose. Images are built in CI. Steps: [deploy/README.md](deploy/README.md).

## Limits
- Only machine-readable boards are tracked. Careers pages on Darwinbox, Oracle HCM, SuccessFactors and similar platforms appear as links in "Who's hiring", not as jobs in the feed.
- "Who replies" fills slowly by design: it needs forwarded email evidence from many students.
