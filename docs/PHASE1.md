# Phase 1 spec: contracts and acceptance criteria

This is the build contract for Phase 1. The tester session writes tests from it. Every endpoint returns JSON. Errors follow `{ error: <code>, message }`. Auth is the Better Auth session cookie unless the row says otherwise. Every query is scoped to the signed-in user.

## Decisions made for Phase 1
- **Humanizer rules are our own** (`packages/style`), not a vendored copy, so there are no licence questions. They cover stock AI words, "not X but Y" contrasts, em/en dashes, sales words and chatbot residue.
- **Deterministic first.** There is no Gemini key in development. Every writing feature therefore has a deterministic path built from the user's own facts:
  - tailored resume,
  - answers,
  - outreach,
  - email classification.
  - AI is an optional upgrade. When used, its output must pass the lint check and the fact-lock check, or it is thrown away.
- **Career pages reuse `companies`.** A page that only exposes schema.org JSON-LD becomes a company row with `ats = 'jsonld'` and `token = <page URL>`, polled every 6 hours through the SSRF-safe fetcher.
- **Imports run in the worker.** The API stores the uploaded rows as `pending`. A worker cron claims them in batches (`for update skip locked`). The API never holds a pg-boss connection.
- **Outreach drafts are not stored.** They are generated on demand and copied by the user.
- **Public pages are SPA routes.** Prerendering for SEO is Phase 2. `sitemap.xml` is served by the API (Caddy maps `/sitemap.xml`).

## Data model (migration `0001_phase1`)
| Table / column | Purpose |
|---|---|
| `companies.ats` | Gains `workable`, `smartrecruiters`, `jsonld`. Plus new `careers_url`, `platform` (detected label, e.g. `darwinbox`) |
| `jobs.trust` | `official` (default), `partner` or `community` |
| `jobs.scam` | jsonb `ScamResult`, nullable |
| `jobs.hidden` | Bool; admin-hidden or scam level `block` |
| `career_imports` | id, created_by, file_name, total, created_at |
| `career_import_rows` | id, import_id, row_number, company_name, url, status (`pending`, `working`, `tracked`, `jsonld`, `unsupported`, `no_jobs`, `failed`, `duplicate`, `invalid`), platform, company_id, jobs_found, message, updated_at |
| `drives` | id, company_name, title, official_url, batches int[], eligibility text, registration_opens, registration_closes, exam_date (dates), created_by, created_at |
| `telegram_sources` | id, chat_id (text, unique), title, enabled, added_by, created_at |
| `connections` | user_id PK, inbox_token unique, telegram_chat_id unique, telegram_link_code, telegram_link_expires_at, extension_token_hash unique, extension_token_created_at |
| `answer_bank` | id, user_id, key, question, answer, updated_at; unique (user_id, key) |
| `resume_versions` | uuid, user_id, job_id nullable, doc jsonb `ResumeDoc`, source (`base`, `tailored`, `ai`), lint jsonb, approved_at, created_at |
| `apply_queue` | uuid, user_id, job_id, resume_version_id, answers jsonb `[{key,question,answer,source}]`, checklist jsonb `{resume,answers,opened,submitted}` (bools), status (`preparing`, `ready`, `applied`, `dropped`), created_at, updated_at; unique (user_id, job_id) |
| `applications` | Gains `link_token` (unique, set on insert) and `resume_version_id` |
| `resume_views` | id, application_id, viewed_at, ip_hash, ua_family |
| `inbound_emails` | uuid, user_id, application_id nullable, from_addr, subject, received_at, kind, confidence, evidence, applied_status (status the card moved to, or null), body (nulled after 30 days) |
| `reminders` | id, user_id, application_id, kind (`follow_up_5`, `follow_up_10`), due_at, sent_at, dismissed_at; unique (application_id, kind) |

## Pure functions (unit-tested, no I/O)
| Package | Function | Contract |
|---|---|---|
| shared | `checkScam({ text, url, companyName })` → `{ level: 'ok'\|'caution'\|'block', score: 0–100, reasons[] }` | **Block:** asking for any fee or deposit (registration, training, security, laptop, "refundable"). **Caution:** shortened links; free-mail recruiter (gmail.com etc.) next to "HR"/"recruiter"; course or certification sales; WhatsApp/Telegram-only contact; apply domain that is neither an ATS host nor matches the company name; too-good pay (fresher > 25 LPA, "per week/day" earnings, "work from home earn"). Score: block ≥ 70, caution ≥ 30 |
| shared | `learnAffinity(events, now)` → `Affinity` | `events: {type:'save'\|'apply'\|'dismiss', reason?, at, job:{companyName, title, skills[], city?}}`. Weights per skill, company and role keyword; save +1, apply +2, dismiss −1.5, each decayed with a 30-day half-life (`0.5^(ageDays/30)`). A dismiss reason of `company` (alias `not_interested_company`) counts only against the company; `role` (alias `wrong_role`) only against the role; `location`, `pay` and `not_eligible` teach nothing |
| shared | `affinityBoost(affinity, job)` → `{ points: -10..10, reason \| null }` | Reason names the strongest positive source, e.g. "Because you saved roles using React" |
| shared | `classifyEmail({ from, subject, text })` → `{ kind, confidence: 0–1, evidence }` | kind ∈ `confirmation`, `rejection`, `interview`, `assessment`, `offer`, `other`. Known ATS sender domains raise confidence. Evidence is the matching sentence, quoted |
| shared | `matchEmailToApplication(email, apps[])` → `{ applicationId, score } \| null` | Matches company name in sender domain, display name, subject or body; the job title in the subject adds score. Returns null below threshold or on a tie |
| shared | `statusFromEmail(kind, current)` | rejection → rejected; interview/assessment → interview; offer → offer; confirmation → keeps `applied` and refreshes the signal. Never moves a card backwards from offer |
| style | `lintText(text)` → `{ ok, issues: [{ rule, match, index }] }` | Rules: `stock_word`, `not_x_but_y`, `dash`, `sales_word`, `chatbot_residue`, `exclamation` |
| style | `factLock(sourceFacts, text)` → `{ ok, violations[] }` | Every number, year, %, proper noun (capitalised token not at sentence start) and skill in `text` must appear in `sourceFacts` |
| style | `factsFromProfile(profile)` | Fact list from the profile: names, numbers, skills, institutions, project names, URLs |
| style | `buildResume(profile, job?)` → `ResumeDoc` | Deterministic. With a job: required skills you have go first, top 3 projects ranked by skill overlap, summary built from facts only. Without a job: the base resume |
| style | `diffResume(a, b)` → line diff `[{ op: 'same'\|'add'\|'del', text }]` | |
| style | `draftAnswers(profile, bank, job)` / `draftOutreach(kind, profile, job, app)` | Templates filled from facts. LinkedIn note ≤ 300 chars. Every output passes `lintText` |

## Endpoints
| Method and path | Auth | Contract |
|---|---|---|
| `POST /api/admin/imports` | admin | multipart `file` (.xlsx or .csv, ≤ 2 MB, ≤ 2,000 rows). Header row found by name (company/name/organisation; url/careers/career page/link/website). Rows missing `http(s)://` get `https://` added. → 201 `{ id, total, invalid }` |
| `GET /api/admin/imports` | admin | `{ items: [{ id, fileName, total, createdAt, counts:{status:n} }] }` |
| `GET /api/admin/imports/:id` | admin | `{ import, rows[] }` |
| `POST /api/admin/imports/:id/retry` | admin | Sets `failed`/`no_jobs` rows back to `pending` |
| `GET/POST/PATCH/DELETE /api/admin/drives[/:id]` | admin | CRUD; `official_url` must be https |
| `GET /api/drives` | user | Open or upcoming drives (closes ≥ today or null), soonest first, plus `eligible` for the user's batch |
| `GET/POST/PATCH/DELETE /api/admin/telegram-sources[/:id]` | admin | |
| `GET /api/admin/scam-review` | admin | Jobs with scam level ≠ ok, or trust = community |
| `PATCH /api/admin/jobs/:id` | admin | `{ hidden: bool }` |
| `GET /api/answers` | user | Answer bank merged with defaults (`notice_period`, `relocate`, `phone`, `linkedin`, `github`, `portfolio`, `expected_ctc`, `why_company`, `work_auth_india`). Defaults have empty answers |
| `PUT /api/answers/:key` | user | `{ question?, answer }`, key `^[a-z0-9_]{2,40}$`, answer ≤ 4,000 chars |
| `DELETE /api/answers/:key` | user | |
| `POST /api/queue` | user | `{ jobId }`. Idempotent per job. Builds the tailored resume version and draft answers. → 201 or 200 with the queue item |
| `GET /api/queue` | user | Items with job title, company, applyUrl, closedAt, checklist, status |
| `GET /api/queue/:id` | user | Item plus resume version, base resume doc and the diff |
| `PATCH /api/queue/:id` | user | `{ answers?, checklist?, status? }`. `status: 'applied'` creates or updates the application (applied, `resume_version_id` set) and reminders |
| `POST /api/resumes/:id/approve` | user | Sets `approved_at` |
| `PUT /api/resumes/:id` | user | `{ doc }`. The edited doc must pass fact-lock against the profile (422 `fact_lock` with violations otherwise) |
| `GET /api/resumes/:id/pdf`, `GET /api/resumes/base/pdf` | user | `application/pdf` |
| `GET /r/:token` | **public** | Logs a view (bots skipped, the same IP hash within 30 minutes counted once) and serves the application's resume PDF. Unknown token → 404 |
| `GET /api/applications` | user | Each item gains `views: { count, lastAt }`, `emails: [{ kind, subject, receivedAt, evidence }]` and `reminder: { kind, dueAt } \| null` (due, not sent or dismissed) |
| `POST /api/applications/:id/outreach` | user | `{ kind: 'email'\|'linkedin'\|'referral' }` → `{ subject?, text, gmailUrl? }` |
| `POST /api/reminders/:id/dismiss` | user | |
| `GET /api/connections` | user | `{ inboxAddress \| null, telegram:{ linked, botUsername \| null }, extension:{ hasToken, createdAt } }` |
| `POST /api/connections/telegram-code` | user | `{ code, deepLink \| null, expiresAt }`. 8-char code, valid 15 minutes |
| `DELETE /api/connections/telegram` | user | |
| `POST /api/connections/extension-token` | user | `{ token }`, shown once; only its sha256 is stored. Replaces any older token |
| `DELETE /api/connections/extension-token` | user | |
| `POST /api/inbound/email` | HMAC | Header `x-jobradar-signature: sha256=<hex hmac(INBOUND_EMAIL_SECRET, `${timestamp}.${rawBody}`)>` and `x-jobradar-timestamp` (unix seconds) within 5 minutes. A repeated `messageId` is stored once. Body `{ to, from, subject, text, messageId }`. Unknown inbox → 202 (ignored, no leak). → 200 `{ matched, kind, applicationId, moved }` |
| `POST /api/telegram/webhook` | secret header | `X-Telegram-Bot-Api-Secret-Token` must equal `TELEGRAM_WEBHOOK_SECRET` (403 otherwise). `/start <code>` links the account. A private message with a link → resolve → reply with eligibility → add to queue. `channel_post` from an enabled source → resolve links as community shares. Always 200 to Telegram |
| `GET /api/ext/autofill?url=` | extension token (`Authorization: Bearer`) | `{ fields:{ firstName, lastName, fullName, email, phone, linkedin, github, portfolio, city, degree, branch, institution, batch, cgpa }, answers:[{key,question,answer}], resumeUrl, jobId \| null, queueId \| null }` |
| `GET /api/ext/resume.pdf?url=` | extension token | The queue item's approved resume for that job, else the base resume |
| `POST /api/ext/applied` | extension token | `{ url }`. Finds the job by apply/posting URL and marks it applied, with event source `extension`. Idempotent |
| `POST /api/public/check` | public, 20 requests per 15 minutes per IP | `{ text (50–20,000 chars), title?, batch?, degree?, cgpa?, cgpaScale? }` → `{ structured, eligibility \| null }` |
| `GET /api/public/jobs?city=&role=&batch=&page=` | public | Open, fresh (≤ 14 days), India, tech, entry-level jobs that are not hidden; limited fields |
| `GET /api/public/facets` | public | Cities, roles and batches with counts (for the public index page) |
| `GET /api/public/sitemap.xml` | public | |

## Workers (pg-boss crons)
- `career-import` every minute: claims up to 8 pending rows and runs discovery:
  - ATS link → track the board;
  - otherwise fetch the page → embedded boards → JSON-LD → follow one same-site "careers/jobs" link → platform label;
  - Workable and SmartRecruiters handled the same way as the other ATS boards.
- Company polling covers `jsonld` companies too, every 6 hours.
- `reminders` hourly: due reminders whose application is still `applied` with no newer signal are sent by email (Resend) and/or Telegram, then marked sent. Others are marked dismissed.
- `retention` daily: null out `inbound_emails.body` older than 30 days.
- `adzuna` daily, only when `ADZUNA_APP_ID`/`ADZUNA_APP_KEY` are set: India software fresher queries → `trust = 'partner'`.

## Extension (`apps/extension`, MV3)
- `host_permissions` cover the ATS domains, `docs.google.com/forms` and the API origin. Popup settings: API base URL and token.
- The content script detects the form type and fills:
  - mapped fields by label, `name` and autocomplete;
  - select and radio options by text match;
  - the resume file through `DataTransfer`.
- It skips anything sensitive: gender, race, ethnicity, caste, religion, disability, veteran status, date of birth, age, marital status, Aadhaar, PAN, passport, salary history.
- Uncertain matches (score < 0.8) get an amber outline. The extension **never clicks submit**.
- When the URL or page text shows a confirmation ("thank you for applying", "application submitted", `/confirmation`), it posts `/api/ext/applied`.

## Web pages
- `/queue`, `/queue/:id` (resume diff + approve, answers, checklist, open the apply link)
- `/answers`
- `/connections`
- `/check` (public)
- `/fresh` and `/fresh/:facet/:value` (public)
- `/share` (PWA share target: `?title=&text=&url=`)
- Admin tabs: Imports, Drives, Telegram, Scam review
- Board cards: views, email evidence, a follow-up reminder and an outreach drawer
- The feed shows a "Drives closing soon" strip and the affinity reason

## Acceptance
- Unit: the pure functions above, each with positive, negative and edge cases.
- Integration (API + Postgres):
  - every new endpoint covers auth, user isolation, validation and idempotency;
  - the HMAC is rejected when the body is tampered with or the timestamp is stale;
  - the Telegram secret is enforced;
  - `/r/:token` dedupe works;
  - the public rate limit returns 429.
- Extension: tested in Playwright against fixture pages (Greenhouse-, Lever-, Ashby- and Google-Forms-like):
  - mapped fields are filled;
  - sensitive fields stay untouched;
  - the submit handler never fires;
  - the confirmation page calls `/api/ext/applied`.
