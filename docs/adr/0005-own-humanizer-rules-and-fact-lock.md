# 0005: Writing is deterministic first, checked by code, and fact-locked

**Status:** accepted, Dec 2026

## Decision
- Resumes, form answers and outreach drafts are built from templates over the user's own profile (`packages/style`). An AI rewrite is optional, never required.
- Every piece of generated text runs through `lintText` (stock words, "not X but Y", dashes, sales words, chatbot residue, exclamation marks) and `factLock`.
- Fact-lock rejects any number, percentage, spelled-out number, capitalised name, skill, URL or email that is not in the user's data or the target job. A percentage is only vouched for by the same percentage.
- Resume edits by the user go through fact-lock too (`PUT /api/resumes/:id` returns 422 `fact_lock`).
- We wrote our own rules instead of vendoring a prompt, so they are testable code. There is no "AI watermark removal".

## Consequences
The default text is plainer than a free-form LLM rewrite, and it can never invent an internship or a metric. It works with no AI key at all.
