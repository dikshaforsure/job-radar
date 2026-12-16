# 0008: Inbound email and Telegram are signed webhooks into the same rules

**Status:** accepted, Dec 2026

## Decision
- Each user gets a forwarding address `<inboxToken>@INBOUND_EMAIL_DOMAIN`. Cloudflare Email Routing hands mail to `apps/email-worker`, which POSTs it with `HMAC-SHA256(secret, "${unixSeconds}.${rawBody}")`. The API rejects a bad signature or a timestamp more than 5 minutes off, and stores a message id once.
- Classification and matching are pure functions (`classifyEmail`, `matchEmailToApplication`, `statusFromEmail` in `packages/shared`). A card moves only at confidence ≥ 0.8 and never backwards; the evidence line is shown on the card. Bodies are deleted after 30 days.
- Telegram updates must carry the webhook secret header. A user links their chat with a one-time `/start CODE`. Forwarded links go through the same resolver and scam rules as pasted links.

## Consequences
No mailbox OAuth and no reading of a user's whole inbox: the user decides what to forward.
