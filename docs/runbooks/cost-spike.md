# Runbook: AI cost spike

**Alert:** `AiSpendHigh`.

1. `select task, count(*), sum(cost_micros)/1e6 from ai_runs where created_at > now() - interval '1 day' group by 1 order by 3 desc;`
2. One task dominating with a low cache-hit rate usually means a prompt version bump re-ran the backlog; it settles.
3. One user dominating: they're capped by `AI_USER_DAILY_LIMIT`; lower it if needed.
4. Hard stop: set `AI_ENABLED=false` and `docker compose up -d`. Every feature has a rule-based path, so the app keeps working.
5. The shared budget `AI_DAILY_BUDGET_USD` already refuses calls past the cap; BYOK calls don't count toward it.
