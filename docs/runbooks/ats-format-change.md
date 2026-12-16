# Runbook: an ATS changed its format, or ingestion is stale

**Alerts:** `IngestionStale`, `CompaniesOverdue`.

1. Admin → Supply and health: which source's companies are failing (`last_error`)?
2. Fetch one board by hand from the server: `curl -A JobRadarBot/0.1 <boardApiUrl>` and compare with the fixture in `packages/ats/test`.
3. If the shape changed: update the normalizer in `packages/ats/src/adapters.ts`, add the new response as a fixture test, deploy.
4. Failing companies back off exponentially (max 24 h) and recover by themselves after the fix.
5. If a source blocks us: stop polling it (set `active = false`) and record the decision in `docs/supply-check.md`. Never work around a block.
