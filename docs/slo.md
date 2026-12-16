# Service levels

| SLO | Target | Measured by | Alert |
|---|---|---|---|
| Freshness | 95% of companies checked within 90 min of their due time | `companies_overdue` | `CompaniesOverdue` |
| Ingestion alive | a successful board fetch at least every 90 min | `ingest_minutes_since_success` | `IngestionStale` |
| Feed latency | P95 < 300 ms | `http_request_duration_seconds{route="/api/jobs/feed"}` | `FeedLatency` |
| Queue health | oldest waiting job < 15 min | `queue_oldest_seconds` | `QueueBacklog` |
| AI validity | ≥ 99% schema-valid outputs | `ai_schema_invalid_today / ai_calls_today` | `AiInvalidOutputs` |
| Errors | < 2% 5xx | `http_request_duration_seconds_count{status=~"5.."}` | `ApiErrorRate` |
| Uptime | 99.5% a month | external check on `/api/health` (UptimeRobot / Better Stack) | provider |
| Supply (north star) | ≥ 15 eligible fresh jobs per active user per week | `fresh_india_entry_jobs`, admin dashboard | `JobSupplyLow` |

Alert rules: `deploy/alerts/rules.yml`. Load-test evidence: `docs/load-test.md`.
