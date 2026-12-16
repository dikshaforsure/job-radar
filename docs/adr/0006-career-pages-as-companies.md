# 0006: Career-page imports become companies, read by the worker

**Status:** accepted, Dec 2026

## Decision
- An admin uploads an .xlsx/.csv of career-page links. Rows go into `career_import_rows`; the HTTP request only parses and dedupes (max 2,000 rows, 2 MB).
- The worker claims rows with `FOR UPDATE SKIP LOCKED` (4 at a time, every minute, at most 3 attempts; rows stuck in `working` for 15 min are reclaimed). Many workers can share the queue safely.
- Discovery order: ATS URL → final URL after redirects → embedded ATS board → schema.org JSON-LD on the page → one same-site careers link → platform label (Workday, Darwinbox, …) → no jobs.
- A page with JSON-LD becomes a company with `ats = jsonld`, polled every 6 h. Jobs from it get `trust = official` but still pass the scam rules.

## Consequences
The 400-company sheet is ingested without anyone babysitting a request. Rows labelled with an unsupported platform show where the next adapter pays off.
