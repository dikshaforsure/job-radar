# Day-1 supply check (16 Dec 2026)

The plan's gate: before building more UI, count active **India + fresher/intern** roles from the seed sources. Target: about 300.

## Result: the gate is not met
| Measure | Count |
|---|---|
| Board slugs tried (Greenhouse, Lever, Ashby) | 268 |
| Boards that exist | 87 |
| Boards ingested (with India roles) | 57 |
| Open postings ingested | 10,489 |
| …in India (incl. remote-India) | 1,421 |
| …India and a tech role | 606 |
| **…India, tech and entry level** | **51** |

The raw probe (`pnpm supply-check`, `apps/api/reports/supply-check.json`) counted 157 India postings with fresher signals. After the stricter rules (non-tech titles removed; "II"/"SDE 2" not counted as entry level unless the posting says ≤1 year), 51 remain.

## Why it is low
- Global ATS boards (Greenhouse/Lever/Ashby) are mostly used by US-headquartered companies. Their India openings skew senior.
- Indian startups and mid-size companies often use Darwinbox, Keka, Zoho Recruit, or their own career pages, which no adapter covers yet.
- Mass-fresher hiring (IT services, GCC campus programs) runs through registration drives, not standing postings.

## What closes the gap (in order of payoff)
1. **JSON-LD career pages** (`packages/ats/src/jsonld.ts` already parses `JobPosting`): run sitemap discovery over a list of about 300 Indian product companies and GCCs.
2. **More ATS slugs:** grow `apps/api/src/seed/verified-boards.json` from India-focused lists (YC India batch, Indian unicorns, GCC directories). Each new board costs one probe.
3. **Users adding links** (already live: Add link → resolver → the whole company board is tracked for everyone).
4. **Phase 1 sources:** Indian ATS adapters where public endpoints and terms allow; a fresher-drive tracker entered by admins; licensed aggregator APIs (Adzuna, Careerjet, Jooble) after a terms review.

Re-run `pnpm supply-check` after each source is added and update this table. The north-star number (eligible fresh India jobs per active user per week, target ≥15) appears on the admin page once there are users.
