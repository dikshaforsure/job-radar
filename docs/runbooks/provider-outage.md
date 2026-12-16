# Runbook: AI provider or dependency outage

**Alerts:** `ApiErrorRate`, `AiInvalidOutputs`.

1. Check Sentry for the failing route and the provider's status page.
2. AI outage: calls fail fast into `AiUnavailableError` and pages fall back to rules. If errors are noisy, set `AI_ENABLED=false`.
3. Email (Resend) outage: digests fail and retry next run; nothing to do.
4. Postgres down: `/api/health` returns 503 and Caddy drops both API copies; restore with `docker compose up -d postgres`, then see `restore.md` if data is damaged.
5. Cloudflare outage: nothing on our side; the uptime check reports it.
