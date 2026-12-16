# Threat model (STRIDE)

Scope: the API, worker, web app, browser extension, link resolver, inbound email, Telegram webhook, BYOK, calendar and resume links. Last reviewed Dec 2026.

## Assets
- Profiles (education, contact details), applications and forwarded emails: personal data.
- Secrets: session cookies, extension tokens, calendar tokens, BYOK keys, webhook secrets, the BYOK master key.
- Trust: a job shown as "official" must come from the company; eligibility verdicts must come from rules, not from text in the JD.

## Entry points and mitigations
| Entry point | Threat (STRIDE) | Mitigation | Where |
|---|---|---|---|
| Session API `/api/*` | **S**poofing, **E**levation | Better Auth sessions on every route; every query scoped by `userId`; admin by `ADMIN_EMAILS` only | `auth.ts`, routes |
| Pasted links, career-page imports | **I**nfo disclosure (SSRF), **D**oS | `safeFetch`: https only, DNS-resolved IP checked against private/loopback/link-local/metadata ranges on every redirect, size and time caps | `lib/safeFetch.ts` |
| JD / resume / email text into AI | **T**ampering (prompt injection) | Text sits in tagged blocks after the instructions; our tags inside the text are defused; output is schema-validated; fit-check claims must quote the source; eligibility is decided by rules only | `ai/runAiTask.ts`, `lib/grounding.ts`, `test/phase2/injection.test.ts` |
| Generated resume / drafts | **T**ampering (invented facts) | Fact-lock on every generated or edited resume | `packages/style` |
| Inbound email `/api/inbound/email` | **S**poofing, **R**eplay | HMAC over `timestamp.body`, ±5 min window, message-id dedupe, unknown inbox → 202 without detail | `routes/integrations.ts` |
| Telegram webhook | **S**poofing | Secret-token header; chats linked only with a one-time code | `routes/integrations.ts` |
| Extension `/api/ext/*` | **S**poofing, **I**nfo disclosure | Hashed bearer token, CORS only for extension origins, no cookies; extension never submits forms and never fills sensitive or other-person fields | ADR 0007 |
| Calendar feed `/cal/*`, resume links `/r/*` | **I**nfo disclosure | Unguessable tokens (hashed at rest for calendar), rate limited, revocable; `robots.txt` disallows both | `routes/phase2.ts` |
| BYOK | **I**nfo disclosure | AES-256-GCM envelope encryption; key never returned or logged; calls on it skip shared caps but are still logged without the key | `lib/byok.ts` |
| Public pages `/api/public/*` | **D**oS, **I**nfo disclosure | Per-IP limits (`CLIENT_IP_HEADER` behind Cloudflare), 2-min snapshots; responsiveness shown only at ≥ 10 applications from ≥ 5 users | `routes/integrations.ts`, `services/phase2.ts` |
| Referral board | **I**nfo disclosure, abuse | Same college only; requester sees no referrer identity; 1 request per company per month, 5 pending max; report button | `routes/phase2.ts` |
| `/metrics` | **I**nfo disclosure | Not routed by Caddy; refuses any request carrying forwarding headers | `services/metrics.ts` |
| Admin actions | **R**epudiation | Every application change is an append-only `application_events` row; import rows keep their outcome | schema |
| Postgres | **I**nfo disclosure | Internal Docker network only, no published port; nightly offsite backups | `deploy/` |

## Residual risks
- A compromised user device exposes that user's session and extension token (revocable from Connections).
- Scam detection is heuristic: community-shared jobs still show a "community" trust label.
- Losing `BYOK_MASTER_KEY` makes stored user keys unreadable; users re-add them. It is not in backups.

## Checks in CI
CodeQL (JS/TS), Dependabot, OWASP ZAP baseline against the built app, the injection fixtures above, and the SSRF suite in `test/safety.test.ts`.
