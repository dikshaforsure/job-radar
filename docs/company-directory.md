# Company directory

800 companies that hire engineers in India, from a curated spreadsheet (`Master_800_Hiring_Companies_and_Startups_Sorted_by_Job_Volume_2026.xlsx`). The directory is what the radar starts from. It decides which careers pages are read, how often, and which companies a student is pointed to when their feed is thin.

## Load it
1. Convert the spreadsheet to JSON in `.data/imports/` (gitignored): `hiring-companies-2026.json` (one object per company) and `hiring-resources-2026.json` (job portals and investor boards).
2. `pnpm db:import-directory` (or `pnpm --filter @jobradar/api db:import-directory -- <companies.json> <resources.json>`).

Re-running it is safe. Rows are upserted by slug, and a row goes to discovery only once (when it has no import row yet).

## What happens to each row
| Step | Where | Rule |
|---|---|---|
| Map | `toDirectoryRow` (`apps/api/src/services/directory.ts`) | Employer type from category and sector (`employerType`), cities and Pan-India/remote from the hub list (`directoryCities`), role keys from role hints (`directoryRoles`), ATS hint from the hiring-channel note. All pure functions in `packages/shared/src/directory.ts`. |
| Never-read check | `blockedSite` | LinkedIn, Naukri, Indeed and WhatsApp links are never fetched. Other job boards are refused, except their own `/careers` page. Those rows are kept as **link only**. |
| Discovery | worker, `processImportBatch` → `discoverCareerPage` | Reads the careers page once. It follows an ATS link or an embedded board (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday, Keka), falls back to schema.org `JobPosting` data, and tries likely board names when the page or the spreadsheet names a public ATS. A board is kept only if it has jobs. |
| Sync | `syncDirectory` | Copies the discovery result back to the directory row. A tracked company is polled at a rate set by its hiring volume (`pollMinutesFor`): 30 min at ≥ 1,000 openings, down to 6 h for small or unknown ones. |

## Where students see it
- **Feed:** each card names the employer type. There is a filter for it, and a small, named boost (`directoryBoost`) for companies that hire freshers regularly.
- **"Companies hiring for you"** (`GET /api/directory/suggestions`): directory companies scored against the profile's roles, cities and remote preference (`directoryMatch`), with the reasons shown. It is folded above the feed, and opened below it when the feed has fewer than 5 jobs.
- **Who's hiring** (`/directory`, public): search and filters for city, role, sector, employer type and fresher hiring, with the careers link for each company and "N open on the radar" for tracked ones. Job portals from the spreadsheet are listed underneath as links only.

## Coverage (dev database, 17 Dec 2026)
125 companies tracked through a public feed (Greenhouse 32, Ashby 30, Keka 27, Workday 25, Lever 7, SmartRecruiters 3, Workable 1) and 10 through page data, with about 1,440 open India jobs between them. Most of the rest are careers pages with no public feed:
- **Darwinbox** portals sit behind the vendor's sign-in app and have no public feed (even `robots.txt` redirects to SSO), so they stay link only.
- **Oracle HCM, SuccessFactors, iCIMS, Phenom, Eightfold** have no public feed either.
- Some sites refuse automated reads (HTTP 403), and some links in the sheet are dead (HTTP 404).

The admin "Career pages" tab lists each row's outcome. Fixing a dead link in the spreadsheet and re-importing re-queues only the new rows.

## Loading it on a hosted database
Admin → Career pages also accepts the directory as one `.json` file (`{ "source", "companies", "resources" }`), so no database password is needed on your machine. It runs the same import as `pnpm db:import-directory` and is safe to repeat.

After changing the rules in `packages/shared`, re-run them over stored jobs from the worker's shell: `node dist/reclassify.js`.
