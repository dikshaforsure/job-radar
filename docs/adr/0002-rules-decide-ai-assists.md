# 0002: Rules decide, AI only fills gaps and every AI claim is grounded

**Status:** accepted, Dec 2026

## Context
The product's promise is "clear eligibility". A wrong "you're eligible" costs a fresher an application; a hallucinated strength in a fit check is a lie on their behalf.

## Decision
- **Eligibility and status flags** (likely ghosted, posting closed) are pure functions in `packages/shared`, covered by unit tests. No model is involved.
- **JD extraction** runs rules first (batch years, experience ranges, CTC/stipend, degrees and branches from education sentences only). Gemini may fill fields the rules left empty, and `mergeStructured` lets rules win on exact numbers.
- **Fit check:** a deterministic core (skills matched/missing, each with the JD sentence it came from) always works. The optional AI narrative must quote the profile or the JD, and `keepGrounded` drops any claim whose quote isn't found in the source text.
- AI runs through `runAiTask`, which handles caching by input hash, per-user and global daily caps, logging to `ai_runs`, and wrapping untrusted text in data blocks.

## Consequences
- The app works fully with AI turned off (`AI_ENABLED=false`); tests run that way.
- Rule bugs are visible and fixable. Example: `\bit\b` matched the English word "it" as the IT branch, and "BE" matched the verb in all-caps headings. Both were fixed with tests, and `scripts/reclassify.ts` re-ran the rules over 10,513 stored jobs.
