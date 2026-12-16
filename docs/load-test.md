# Load test

## How to run
- **Local:** `source .tooling/env.sh && pnpm load`. Starts its own API on :4200 against the dev database, signs up a throwaway user, runs each scenario for 20 s with 50 connections (autocannon), deletes the user and writes `load/results.json`. `LOAD_SECONDS` changes the duration.
- **CI:** the `load` job in `.github/workflows/ci.yml` runs `load/k6/api.js`: the signed-in feed at a constant 200 requests/s plus public pages at 100/s for 30 s. It fails if P95 ≥ 300 ms or more than 1% of requests fail.

## Latest local result
2026-12-16, Windows laptop, API and Postgres 17 on the same machine, 1 API process, 50 connections, 15 s per scenario. Times in ms. autocannon reports p97.5, not p95, so the SLO is checked against p97.5 (stricter).

| Scenario | req/s | p50 | p90 | p97.5 | p99 | errors | P95 < 300 ms |
|---|---|---|---|---|---|---|---|
| feed (signed in) | 614 | 73 | 113 | 151 | 187 | 0 | met |
| board (signed in) | 689 | 66 | 98 | 115 | 125 | 0 | met |
| public fresh jobs | 1083 | 45 | 66 | 82 | 101 | 0 | met |
| public insights | 2740 | 15 | 30 | 46 | 61 | 0 | met |

## What changed to get there
The first run missed the feed SLO: 171 req/s, p97.5 547 ms. Every request read up to 3,000 candidate jobs and scored them all.
1. **Shared candidate snapshot.** The open India entry-level jobs are the same for every user. One snapshot is kept for 60 s, and concurrent misses share one query. p97.5 stayed at 564 ms, so the query was not the main cost.
2. **Parallel per-user reads.** Saves, dismissals and learned affinity are read together (two queries in parallel instead of four in a row). p97.5 492 ms.
3. **Per-user scored cache.** Scoring is the same for page 1, page 2 and every tab, so the scored list is kept per user (up to 5,000 users) until their profile or the snapshot changes, or a board change arrives over LISTEN/NOTIFY (ADR 0010). Result: the table above.

The Better Auth session cookie cache was tried and dropped: it keeps a deleted account's session working for its max age, and the integration suite caught that.

## Limits of these numbers
- The dev database has tens of candidate jobs; production will have thousands. Scoring is linear in candidates (about 7 ms for 52 jobs, measured in-process), and the per-user cache limits that to one scoring per user per minute.
- One process on a laptop. Production runs two API copies behind Caddy on a 4-core ARM VM.
