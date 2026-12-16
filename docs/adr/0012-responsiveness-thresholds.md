# 0012: The Responsiveness Index uses only inbox evidence and publishes above a threshold

**Status:** accepted, Dec 2026

## Decision
- An application counts only if its user forwards email to Job Radar at all. A reply is a forwarded rejection, assessment, interview or offer email matched to that application. Without forwarding there is no evidence either way, so those applications are left out instead of counted as ghosted.
- An application is judged once it has a reply or is 21 days old. Ghost rate = judged without reply ÷ judged.
- A company's rates are public only at ≥ 10 applications from ≥ 5 users. Below that the page says only that data is being collected, because a few users' outcomes would be identifiable.
- The rule is a pure function (`responsiveness` in `packages/shared/src/market.ts`), recomputed nightly into `company_stats`.

## Consequences
The index fills slowly, and only for companies many users apply to. That is the price of numbers a company can't dispute as guesswork.
