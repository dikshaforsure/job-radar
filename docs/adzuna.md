# Adzuna (licensed partner feed)

Adds India fresher and entry-level tech ads from employers whose own sites we can't read. Code: `apps/api/src/services/adzuna.ts`.

## Switching it on
1. Register for a free key at https://developer.adzuna.com/ and read the limits shown in the account.
2. Set `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` on the **worker** (the API doesn't need them). `ADZUNA_MAX_CALLS` (default 60) caps the calls per nightly run; set it under the account's limit.
3. Restart the worker. It reads Adzuna straight away the first time, then nightly at 06:30 IST. The log line is `adzuna` with `calls`, `stored` and `stopped`.

## What the terms ask for (read 19 Dec 2026)
Terms: https://developer.adzuna.com/docs/terms_of_service
- Publishing their listings is a permitted use. Every displayed ad needs an "Adzuna" label of at least 116 x 23 px linked to Adzuna (`AdzunaLabel.tsx`).
- **A product that earns revenue or leads needs a licence agreement.** Get one before charging users, running ads or taking money from employers.
- If access ends, their data must be removed: `delete from jobs where source = 'adzuna'`.

## Choices
- The API returns a snippet, not the full ad. The job page says so, and an ad with no rules found isn't counted under "Eligible only".
- Ads are kept out of public pages, market insights and company counts.
- If the company's own posting is also in the feed, the Adzuna copy is dropped.
- Ads not seen for 21 days are closed.
