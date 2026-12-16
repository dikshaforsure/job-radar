# 0001: TypeScript monorepo, Express + Postgres + pg-boss

**Status:** accepted, Dec 2026

## Context
The app is built and run by one developer on free tiers. It needs a web app, an API, background ingestion, and (in Phase 1) a Chrome extension and a Telegram bot, all sharing the same rules.

## Decision
- A pnpm workspace with `apps/api`, `apps/web` and `packages/{shared,ats}`. Zod schemas and the hard rules live in `packages/shared`, so the API, the web app and the future extension run the same code.
- Express 5 with Drizzle (node-postgres) and Better Auth (sessions stored in Postgres).
- **pg-boss** for queues and cron, so Postgres is the only stateful service (no Redis).
- Postgres 17 with pg_trgm. pgvector is in the image but unused until semantic matching is worth it (Phase 2, more than 2,000 active jobs).

## Consequences
- One database to back up, monitor and secure.
- Queue throughput is bounded by Postgres. That is fine at this scale; Phase 2 revisits it if queue age alerts fire.
