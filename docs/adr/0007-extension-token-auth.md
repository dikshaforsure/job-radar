# 0007: The browser extension uses a revocable bearer token, not the session cookie

**Status:** accepted, Dec 2026

## Decision
- Users create an extension token on the Connections page. It is shown once (`jrx_` + 32 random bytes); only its SHA-256 is stored. Creating a new one replaces the old one; revoking deletes it.
- `/api/ext/*` accepts only `Authorization: Bearer jrx_…`, allows CORS only from `chrome-extension://` and `moz-extension://` origins, and never reads cookies.
- Only the extension's service worker talks to the API, so the token never reaches page scripts. Host permissions cover known ATS domains and Google Forms; others are requested per origin.
- The extension fills fields, never clicks Submit, never fills sensitive questions (gender, caste, disability, salary history…) or fields about someone else (referrer, emergency contact), and outlines low-confidence fills in amber.

## Consequences
A leaked token can read autofill data and mark applications applied, nothing else, and is one click to revoke.
