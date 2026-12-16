# Product

<!-- impeccable:product-schema 1 -->

<!-- Written from the approved build plan (docs/PLAN.md) and the owner's answers during planning; no separate interview round. -->

## Platform

web

## Users
Indian college students and recent graduates with 0–2 years of experience (B.Tech/BE/BCA/MCA, mostly CS/IT/ECE), hunting for internships and first jobs. They search on phones between classes and on laptops in the evening, apply to many roles, and mostly hear nothing back. Secondary user: the owner, as admin watching job supply and AI spend.

## Product Purpose
Job Radar watches official company job boards, turns each job description into clear eligibility (batch years, degree, branch, CGPA, backlogs, skills, pay, location), ranks fresh India roles against the student's confirmed profile, and tracks every application, flagging when it is likely ghosted or when the posting was taken down (likely filled). Success: a student sees eligible, fresh roles within a day of posting, understands in seconds whether they qualify, and always knows where each application stands.

## Positioning
Eligibility-first: every requirement is shown as pass / fail / "add info" against the student's own profile, with the job description's exact words as evidence. Jobs come only from official company feeds, never scraped job sites. Fit-check claims must quote the profile or the JD; unsupported AI claims are dropped. The student always applies on the company's own page and clicks Submit themselves.

## Operating Context
Used alongside college placement-cell notices, Telegram/WhatsApp job channels, LinkedIn and email. Students compare many postings quickly, often on mid-range Android phones over mobile data. Resumes are PDFs. Applications happen on Greenhouse, Lever, Ashby and company career pages.

## Capabilities and Constraints
- Phase 0: email/password and Google sign-in; resume PDF → draft profile the student confirms field by field; ranked feed with Strong / Stretch buckets, filters and a "Fresh <24h" mark; job detail with eligibility checklist, extracted facts and ambiguities; fit check; paste any apply link to add a job; application board (Saved, Applied, Interview, Offer, Rejected, Withdrawn) with "Likely ghosted" and "Posting closed" flags; daily email digest; admin supply stats.
- Never auto-submits applications, never solves CAPTCHAs, never stores job-portal passwords, never scrapes LinkedIn/Naukri/Indeed/WhatsApp.
- AI never invents facts; when AI is off or over budget, rule-based results are shown and the UI says so.
- Terminology: "batch" = graduation year; CGPA on a 10-point scale by default; pay as stipend per month (₹) or CTC in LPA.
- Free-tier hosting during development; Phase 1 adds a Chrome extension, Telegram bot and tailored resumes.

## Brand Commitments
Name: Job Radar. Voice: plain, honest, specific, no hype, no promises about getting selected.

## Evidence on Hand
Real job data from ~57 official boards (synthetic profiles only for demos). No testimonials, user counts or placement statistics exist; do not invent any.

## Product Principles
1. Show the evidence: every verdict points at the words it came from.
2. Honest over flattering: mismatches are shown and explained, never hidden.
3. The student stays in control: drafts are confirmed, applications are submitted by the student.
4. Fresh beats many: surface new, eligible roles first.
5. Works on a cheap phone on a slow connection.

## Accessibility & Inclusion
WCAG 2.1 AA contrast and keyboard access. English UI; Indian number and currency formats (₹, LPA, lakh).
