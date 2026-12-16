# 0010: Live board updates with Postgres LISTEN/NOTIFY and SSE

**Status:** accepted, Dec 2026

## Decision
- Triggers on `applications`, `apply_queue` and `interactions` call `pg_notify('board_changed', user_id)`. Every API copy holds one `LISTEN` connection and forwards a bare `changed` event to that user's open tabs over Server-Sent Events (`GET /api/events`); the tab refetches through its normal, authorised API calls.
- The same notification drops the API's cached feed scoring for that user, so a save or dismiss made through either API copy, the worker or the extension shows up at once.

## Why not WebSockets or Redis
Updates are one-way and rare. SSE works through Caddy and Cloudflare with plain HTTP, reconnects by itself, and needs no extra service. Postgres already sees every write, so it is the cheapest fan-out between the two API copies.

## Consequences
Events carry no data, so nothing leaks if a stream is misrouted. At most 6 streams per user; a 25 s comment line keeps proxies from closing idle streams.
