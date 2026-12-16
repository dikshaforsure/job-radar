# 0009: Workday through its public career-site JSON

**Status:** accepted, Dec 2026

## Decision
- Many large employers in India (MNC offices, GCCs) post only on Workday. A `*.myworkdayjobs.com` career site loads its listings from `POST /wday/cxs/{tenant}/{site}/jobs`, the same public JSON any visitor's browser reads. The adapter reads that endpoint and nothing behind a login.
- Polite by construction: search "India", at most 5 pages of 20 per poll, details for at most 40 postings that look Indian, and only postings with a readable detail page are kept. Token `tenant.wdN|Site`, detected from career-page URLs and embeds.

## Consequences
Big Workday tenants are sampled, not mirrored: a poll sees the newest ~100 India results. That is the part freshers need, and keeps each poll to about 45 requests.
