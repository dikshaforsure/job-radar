---
version: 1
slug: "src"
primary_target: "src"
related_targets: []
---

# Job Radar web app (Phase 0)

Scope: apps/web — sign-in, onboarding (resume upload + profile review), feed, job detail + fit check, paste-a-link, application board, profile, admin stats.
Mode: Operate. Audience and job: see PRODUCT.md. Mobile-first (360–414px), works on laptop.
Constraints: standard web controls; no invented stats or testimonials; demo data labelled synthetic.

## Direction contract

THESIS: Applying for jobs is sending letters into a postal system that rarely writes back; Job Radar is the post office counter that shows where every letter went and whether you were eligible to send it. Refuses the category default of a grey SaaS dashboard with a purple accent and match-percentage donuts.

OWN-WORLD: India Post. Shell is a postal-red band (header and mobile tab bar). Ground is inland-letter blue, a single 9-step blue-grey ramp that supplies every neutral (raise from the exposure-record challenger: one tonal ramp is the only neutral token set). Ink-navy text and primary buttons. Postmark violet is reserved for dates and freshness only. Pass green, needs-info amber, fail red-orange carry eligibility. Type: Mukta (Ek Type), tabular numerals for pay, CGPA and dates. Hairline-ruled form fields like a consignment receipt; square-ish 6px corners.

STORY: The student sees fresh roles ranked for them, each with an eligibility line they read in two seconds; opens one, sees every requirement checked against their profile with the JD's own words; applies on the official page; tracks it on the board, where silence turns into a "No reply" stamp and a closed posting into "Posting closed".

FIRST VIEWPORT: Red header band with wordmark, paste-link field and the account menu. Below it, bucket tabs (Strong / Stretch / All, with counts) and a filter row. Then job rows: title, company, city · mode, pay, a three-dot eligibility strip (batch, degree/CGPA, skills) and the top reason; the circular postmark for postings first seen within 24h sits at each row's top-right. Primary action per row: Open; secondary: Save.

FORM: candidate 7 of 7 grounded (India Post speed-post and inland letter), seed:fb3bdf408780c5c0. Signature move: the circular postmark date stamp marks time-based state everywhere: "Fresh" on new postings, "Applied" date on board cards, and "No reply · 21 days" / "Posting closed" cancellation stamps. Raises: from the ticket-wallet challenger, nothing disappears, it cancels (closed and rejected items stay visible, struck and stamped). From the orienteering challenger, postal red is reserved for the shell and the single active selection. From the botanical folio, every job row shares one fixed eligibility-strip layout so rows compare at a glance. From the airport sign system, one message per line, in sentence case.

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

Open decisions: dark theme deferred to Phase 1.
