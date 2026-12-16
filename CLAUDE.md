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
- Day-1 supply check: `pnpm supply-check` (results and next sources: `docs/supply-check.md`)
- Seed company boards: `pnpm db:seed` · Re-run extraction rules over stored jobs after changing `packages/shared` rules: `pnpm db:reclassify`

## Layout
- `packages/shared`: Zod schemas, skill taxonomy, India location gazetteer, rule-based JD extraction, eligibility engine, scoring, application status flags.
- `packages/ats`: Greenhouse, Lever and Ashby adapters; JSON-LD `JobPosting` parser; ATS detection from URLs.
- `apps/api`: Express 5 API + pg-boss worker. Uses Drizzle (node-postgres), Better Auth and Gemini through `runAiTask`.
- `apps/web`: React + Vite + Tailwind.
- `deploy/`: Dockerfiles, Compose, Caddy, scripts and the server bootstrap for the Oracle A1 VM. Runbook: `deploy/README.md`. CI: `.github/workflows/`.
- `DESIGN.md`: the design system (tokens, postmark, layout rules). `docs/adr/`: decisions so far.
