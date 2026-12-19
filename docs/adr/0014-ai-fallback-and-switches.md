# 0014: AI calls fall through a route of models; features have kill switches

**Status:** accepted, Dec 2026

## Decision
- Each AI task has an ordered route of `provider:model` pairs (`apps/api/src/ai/routes.json`, overridable with `AI_ROUTES`). The cheapest model goes first, and a stronger or different-provider model is next.
- A call moves to the next route on a provider error or when the output fails the task's schema. Every attempt is logged in `ai_runs` with its model, tokens and cost.
- Each provider has a circuit breaker: 5 failures in 60 s pause it for 30 s, then a single trial call decides. A user's own key (BYOK) is Gemini-only and its 400/401/403 errors don't trip the shared breaker.
- The cache key is the task, prompt version and prompt. It does not include the model, so a fallback answer is reused.
- Feature flags live in Postgres (`feature_flags`) behind a 30 s cache, with stable percentage rollouts by user. `KILL_SWITCHES` in the environment wins, and works when the database is down. Admins change them on Admin → Switches. Gated today: each AI task, email digests, Telegram, inbound email, referrals.
- Breaker state is exported as `ai_breaker_state` on `/metrics`.

- **Personal data (19 Dec 2026):** tasks marked `personal` (resume reading, fit check) skip the shared Gemini key unless `GEMINI_PAID_TIER=true`, because Google may use free-tier content to improve its products. They run on Groq, which does not retain inference data by default. Job descriptions are public and go to Gemini, and stay off Groq to save its daily quota for the personal tasks.
- **Gemini API version:** the client asks for `v1beta`. The SDK defaults to `v1`, where the `-latest` aliases return 404. Models are pinned by name, and each call gives up after 20 s.

## Consequences
A Gemini outage or quota hit degrades to Groq instead of failing. If both are down, the rule-based path that every feature already has (ADR 0002) takes over. The model order is a config change, not a deploy.
