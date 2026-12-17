# Job Radar: notes for Claude Code

The full plan is in `docs/PLAN.md`. Design decisions go in `docs/adr/`.

## Rules for this project
- **Everything stays on F:.** Never write project data, caches, temp files or memory to C:.
  - Run `source .tooling/env.sh` before any npm or pnpm command. It points npm/pnpm caches, the pnpm store, TEMP and the Playwright browsers at `F:/JobHunter/.tooling`.
  - Project memory and notes live in this file and in `docs/`, not in the user-level Claude memory folder.
  - Don't build Docker images locally: Docker Desktop stores images on C:. Images are built in CI.
- **Git identity:** commit as Diksha Anand (the configured identity). Before every push to GitHub, verify the authenticated account is `dikshaforsure`.
- The app never submits applications for the user, never solves CAPTCHAs, never stores portal passwords, and never scrapes LinkedIn, Naukri, Indeed or WhatsApp.
- Hard decisions (eligibility, status flags) are pure functions in `packages/shared`, not AI.
- **Frontend work uses the `impeccable` skill.** The owner delegated design choices: pick what fits the use case without a decision round. The chosen direction (India Post: postal-red shell, inland-letter blue ramp, postmark date stamps) is recorded in `.impeccable/surfaces/src.md` and `PRODUCT.md`.

## Local dev
- Postgres 17 runs from `F:/JobHunter/.data/pg` on **port 5433**. Its connection URL is in `.env` (gitignored).
  - Start: `pg_ctl -D F:/JobHunter/.data/pg -l F:/JobHunter/.data/pg.log start`
  - Stop: `pg_ctl -D F:/JobHunter/.data/pg stop`
- Install: `source .tooling/env.sh && pnpm install`
- Migrate: `pnpm db:migrate`
- Run: `pnpm dev` (API on :4000, web on :5173 with an `/api` proxy) and `pnpm worker` (ingestion jobs)
- Test: `pnpm test` · Typecheck: `pnpm typecheck`
- Extension: `pnpm --filter ./apps/extension build`, then load `apps/extension/dist` unpacked in `chrome://extensions`.
- Email worker: `apps/email-worker` deploys with `wrangler deploy` (set `INBOUND_SECRET` and `API_URL` as wrangler secrets/vars).
- A local test account for UI checks is in `.data/dev-account.txt` (gitignored); it is the dev admin via `ADMIN_EMAILS`.
- E2E: `pnpm e2e` (web journey; starts its own API on :4100 and Vite on :5180 against the test DB) · `pnpm e2e:extension` · Coverage gate: `pnpm coverage`
- Load: `pnpm load` (API on :4200 against the dev DB; results in `docs/load-test.md`). CI runs `load/k6/api.js`.
- Metrics: `GET /metrics` (Prometheus; refused when proxy headers are present, so only reachable inside the server).
- Optional own AI keys need `BYOK_MASTER_KEY` (≥ 32 chars) in `.env`; without it the feature is hidden.
- Day-1 supply check: `pnpm supply-check` (results and next sources: `docs/supply-check.md`)
- Company directory (800 employers from the curated sheet): `pnpm db:import-directory` (reads `.data/imports/*.json`; see `docs/company-directory.md`)
- On Windows, stopping a background `npx tsx src/worker.ts` shell leaves its node child running: find and stop the old `worker.ts` node processes before starting a new worker.
- Seed company boards: `pnpm db:seed` · Re-run extraction rules over stored jobs after changing `packages/shared` rules: `pnpm db:reclassify`

## Layout
- `packages/shared`: Zod schemas, skill taxonomy, India location gazetteer, rule-based JD extraction, eligibility engine, scoring, application status flags.
- `packages/ats`: Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday and Keka adapters; JSON-LD `JobPosting` parser; ATS and platform detection from URLs and pages.
- `packages/style`: deterministic resume, answers and outreach drafts; writing lint; fact-lock (ADR 0005).
- `apps/api`: Express 5 API + pg-boss worker. Uses Drizzle (node-postgres), Better Auth and Gemini through `runAiTask`.
- `apps/web`: React + Vite + Tailwind; installable PWA and Android share target (`public/manifest.webmanifest`, `public/sw.js`).
- `apps/extension`: Chrome MV3 autofill (never submits). `apps/email-worker`: Cloudflare Email Worker that signs and forwards mail.
- Phase contracts: `docs/PHASE1.md`, `docs/PHASE2.md`. Security: `docs/security/threat-model.md`. SLOs: `docs/slo.md`. Runbooks: `docs/runbooks/`.
- `e2e/`: Playwright web journey. `load/`: autocannon runner and k6 script.
- `deploy/`: Dockerfiles, Compose, Caddy, scripts and the server bootstrap for the Oracle A1 VM. Runbook: `deploy/README.md`. CI: `.github/workflows/`.
- `DESIGN.md`: the design system (tokens, postmark, layout rules). `docs/adr/`: decisions so far.
