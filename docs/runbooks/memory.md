# Runbook: memory and database connections on a small host

The free Northflank plan gives each service **0.1 vCPU and 256 MB**. Supabase's free **session pooler
allows about 15 connections** for the whole project. Both limits are shared by the API and the worker.

## Settings for the 256 MB plan

Set these as runtime variables on each Northflank service.

| Variable | API | Worker | Why |
|---|---|---|---|
| `NODE_OPTIONS` | `--max-old-space-size=160` | `--max-old-space-size=160` | V8 collects garbage harder before it reaches the container limit, leaving ~90 MB for buffers and native code. |
| `DB_POOL_MAX` | `4` | `3` | App queries per process. |
| `QUEUE_POOL_MAX` | – | `3` | pg-boss connections in the worker. |
| `WORKER_BATCH` | – | `2` | Boards read at once; big Workday boards hold their JSON in memory. |
| `FEED_CACHE_USERS` | `50` | – | Scored feeds kept in memory (each is up to ~3,000 jobs). |

Connection budget: API 4 + 1 LISTEN + 2 (admin queue view) = 7, worker 3 + 3 = 6, so 13 of 15, leaving
room for a migration or `psql` from the shell. Raise them together with the pooler's pool size.

## What happens when memory fills up

1. **At 80% of the heap limit** (`MEMORY_SHED_PCT`) the memory guard empties the feed caches and logs
   `memory pressure: caches dropped` with the heap, limit and RSS. Feeds get slower for a minute while
   the caches refill. Nothing is lost.
2. **If the heap still hits its limit**, Node exits with `JavaScript heap out of memory`. **If the
   container passes 256 MB**, the host stops it (`OOMKilled`, exit code 137). Either way Northflank
   restarts the container on its own within seconds.
3. **After a restart:** the API reconnects and rebuilds caches from Postgres. Worker jobs that were
   running retry (they have `retryLimit`), and boards that were due are picked up by the next 10-minute
   scan. Every user change is already in Postgres, so a restart costs only in-flight requests.

## What to check

- **Northflank → service → Metrics → Memory.** A saw-tooth under 256 MB is normal. A line that keeps
  climbing between restarts points to a leak.
- **Logs:** search for `memory pressure`, `heap out of memory` or `OOMKilled`. A few a day is fine.
  Several an hour means the settings above are too high for the traffic.
- **Events tab:** shows restarts and their reason.

## What to change

| Symptom | Change |
|---|---|
| API sheds caches often | Lower `FEED_CACHE_USERS` (`0` turns the per-user cache off). |
| Worker restarts during big boards | `WORKER_BATCH=1`. |
| `Connection terminated due to connection timeout` or `max clients reached` in logs | The pooler is full: lower `DB_POOL_MAX`/`QUEUE_POOL_MAX`, or close stray `psql` sessions. |
| Restarts persist with the settings above | Move the service to a 512 MB plan and set `--max-old-space-size=384`. |
