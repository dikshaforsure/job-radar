# Runbook: queue backlog or failed jobs

**Alerts:** `QueueBacklog`, `DeadLettersGrowing`.

1. Admin → Failed jobs: read the error of the newest failures. Same error everywhere usually means one cause.
2. `docker compose logs --tail 200 worker`: is the worker running and claiming jobs?
3. If the worker is down: `docker compose up -d worker`. pg-boss keeps every job; nothing is lost.
4. If one queue is stuck on a slow host (career-import, ingest-company): it backs off per company; confirm the host in the error and leave it, or deactivate that company in SQL.
5. After the cause is fixed, press "Run again" on the failed jobs that still matter (career-import rows can also be retried from Admin → Career pages).
