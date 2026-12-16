# 0003: One Oracle A1 VM, Cloudflare Tunnel, Caddy serving web and API on one origin

**Status:** accepted, Dec 2026. Changes the plan's "web on Cloudflare Pages".

## Context
The plan put the web app on Cloudflare Pages and the API on the VM. That makes two origins, so auth cookies would need cross-site settings (`SameSite=None`, CORS with credentials, trusted origins in two places).

## Decision
- Caddy in the `web` image serves the built SPA and proxies `/api/*` to two API containers, all on **one origin**. Cookies stay `SameSite=Lax` and no CORS is needed.
- Cloudflare still sits in front (DNS, CDN, WAF). Hashed `/assets/*` are cached for a year as immutable; pages are `no-cache`.
- **Cloudflare Tunnel** (`cloudflared` container) dials out, so the VM opens no inbound ports. Postgres is on an `internal: true` Docker network.
- Images are built in GitHub Actions for `linux/arm64` (compile step on the runner's native architecture, prod dependencies under QEMU), pushed to GHCR, and deployed by `deploy/scripts/deploy.sh <sha>`, which migrates and restarts `api1` then `api2` behind health checks.

## Consequences
- If the VM is down, the whole site is down, not just the API. Acceptable for now; an off-server uptime check alerts on it.
- Moving the SPA to Pages later only needs a Pages project with a `/api/*` route to the tunnel; the app code doesn't change.
