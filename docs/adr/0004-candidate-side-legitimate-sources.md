# 0004: Candidate-side only, official sources, the user always clicks Submit

**Status:** accepted, Dec 2026

## Decision
- Jobs come only from official sources: public ATS feeds, schema.org `JobPosting` on company career pages, and links users paste (resolved through an SSRF-guarded fetch with redirect, size and time caps).
- No scraping of LinkedIn, Naukri, Indeed or WhatsApp. No CAPTCHA solving, no portal account creation, no stored portal passwords, no email open-tracking pixels.
- The app never submits an application. Phase 1 autofill stops at a filled form; the user clicks Submit.
- Requests identify as `JobRadarBot/0.1` and carry no user details. Polling is hourly per board, with exponential backoff on failure.

## Consequences
Coverage is lower than a scraper's (see `docs/supply-check.md`). It grows through more official sources, not by crossing these lines.
