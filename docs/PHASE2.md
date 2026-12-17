# Phase 2: production grade

What Phase 2 adds on top of Phase 1, and the decisions behind it. The plan is in `PLAN.md` (section "Phase 2"). Decisions: ADRs 0009 to 0012.

**Status:** done, Dec 2026. Added since: the company directory (ADR 0013, `docs/company-directory.md`), the Keka adapter, Groq fallback with per-task model routes and circuit breakers, and feature switches (ADR 0014). Not yet done: model order chosen by eval score, OpenTelemetry traces, WAL-G backups. They need production accounts and are tracked in `PLAN.md`.

## Features
| Feature | Where | Decision |
|---|---|---|
| Workday adapter | `packages/ats` | Reads the same public JSON a `*.myworkdayjobs.com` career site loads in the browser. It searches "India", reads at most 5 pages of 20 and 40 detail pages per poll, and keeps only postings it could read in full. Token `tenant.wdN\|Site`. |
| Employer Responsiveness Index | `services/phase2.ts`, `/companies`, `/companies/:slug` | Built nightly from **inbox-confirmed** outcomes only (a forwarded email matched to the application). Shown for a company only at ≥ 10 applications from ≥ 5 users. Reply rate, median days to first reply, ghost rate (applied ≥ 21 days, no email, not closed). |
| Fresher Market Insights | `/insights`, `GET /api/public/insights` | Computed from open India entry-level jobs: top must-have skills, CTC and stipend ranges (median, p25, p75), batches being hired, cities. Cached 1 h. |
| Deadline calendar | `GET /cal/:token.ics` | A private, revocable iCalendar feed: deadlines of saved jobs, follow-up reminders, interview-stage cards. Token is stored hashed, like the extension token. |
| BYOK | Connections page, `runAiTask` | Optional own Gemini key. AES-256-GCM envelope encryption: a random per-user data key encrypts the API key; the data key is wrapped by `BYOK_MASTER_KEY`. Never logged, never returned; delete is one click. With a key, the user's AI calls skip the shared daily cap. |
| Interview prep pack | Job page | Deterministic: topics only from the JD's must-have skills, level and stated stages, each linked to its source line. No invented questions about the company. |
| Alumni referral board | `/referrals` | Opt-in. A user lists their current employer; batchmates can send one referral request per company per month, max 5 open requests per user, with a report button. Requests carry the job link and a fact-locked note. |
| Privacy | Profile page | Download all my data (JSON), delete my account (cascades; email bodies already expire after 30 days). |

## Scale
- **Live updates:** Postgres `LISTEN/NOTIFY` on channel `board_changed` with the user id; each API copy streams `changed` events to that user's open tabs over SSE (`GET /api/events`), and the board refetches.
- **Offline reading:** TanStack Query cache persisted to `localStorage` (feed, board, queue; 24 h), so the last state shows without a network.
- **Feed caching:** one shared 60 s snapshot of candidate jobs, plus each user's scored list, dropped on any board change (NOTIFY). Numbers in `docs/load-test.md`.
- **Dead letters:** failed pg-boss jobs are listed in Admin → Failed jobs with a retry button.
- **Metrics:** `/metrics` (Prometheus text, internal only): queue depth and oldest age per queue, minutes since the last successful ingest, AI calls and cost today, HTTP request durations.

## Security
- Threat model: `docs/security/threat-model.md` (STRIDE per entry point).
- Prompt-injection fixtures: JD text with embedded instructions must not change extraction output beyond the schema.
- CI: CodeQL, Dependabot, OWASP ZAP baseline against the built app.

## Tests
- `pnpm coverage`: thresholds on `packages/*` (lines ≥ 90%, functions ≥ 85%). Now: shared 96%, ats 95%, style 100% of lines.
- `pnpm e2e`: Playwright web journey (sign up → feed → prepare → approve → submitted → board; public checker; fresh and insights pages) against its own API on :4100 and Vite on :5180 with the test database. `pnpm e2e:extension`: autofill on saved form pages. Both run in CI (`e2e` job).
- `pnpm load` (autocannon, local) and `load/k6/api.js` (k6, CI `load` job); results in `docs/load-test.md`.
- Resilience (`apps/api/test/phase2/resilience.test.ts`, ATS fake-fetch tests): parallel ingests of one posting, double-tapped apply and queue actions, ATS 304/404/429/5xx and thrown errors.
- Phase 2 API tests (`apps/api/test/phase2/phase2.test.ts`): BYOK round-trip and tamper, calendar tokens and RFC 5545 output, Responsiveness thresholds, referral limits and college matching, export and delete, SSE over NOTIFY. They found two real bugs: the Responsiveness query never matched replies (bare column names inside a Drizzle subquery), and the cookie cache kept deleted accounts signed in.
