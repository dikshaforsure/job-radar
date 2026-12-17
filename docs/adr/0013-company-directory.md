# 0013: A curated company directory drives what the radar reads

**Status:** accepted, Dec 2026

## Context
Supply was limited to boards someone had added by hand. Students also asked where to look when the feed was thin. A curated list of 800 Indian employers came with careers links, hiring hubs, role hints and rough hiring volume.

## Decision
- Store the list as `company_directory`, separate from `companies`. A directory row is what we know about an employer. A `companies` row is a feed we poll. Discovery links the two.
- Every careers link goes through the same discovery as an admin import. Nothing is tracked unless a public feed or page data returns jobs.
- Polling frequency follows hiring volume (30 min to 6 h), so the 800 companies cost about the same as 300 at a flat hourly rate.
- A shared never-read list (`blockedSite`) is enforced inside `safeFetch` on every redirect hop, not just at import. LinkedIn, Naukri, Indeed and WhatsApp are never fetched. Other job boards are shown as links only.
- Directory facts change ranking only through one named, small boost ("Hires freshers regularly", ±3). They never change eligibility.
- Keka is read through the JSON its own careers page loads (`/careers/api/jobs/default/active`; `robots.txt` allows `/careers`). Darwinbox is not read: it has no public feed.

## Consequences
About an eighth of the directory is machine-readable today. The rest is still useful: it appears in "Who's hiring" and in suggestions, with a direct careers link. The never-read rule now protects every fetch path, including links users paste.
