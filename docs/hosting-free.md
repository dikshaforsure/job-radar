# Free hosting: Cloudflare Pages + Northflank + Supabase

This is the setup the live site runs on. The Oracle VM route in `deploy/README.md` still works.

| Piece | Where | Notes |
|---|---|---|
| Website | Cloudflare Pages, project `jobradar-india` | Builds `apps/web` from `main`. `apps/web/functions/_middleware.ts` forwards `/api/*`, `/r/*`, `/cal/*` and `/sitemap.xml` to the API, so the site and API share one origin. |
| API | Northflank service `api` | Built from `deploy/Dockerfile.api`, port 4000. |
| Worker | Northflank service `worker` | Same image, command `node --max-old-space-size=160 dist/worker.js`, no port. |
| Database | Supabase, session pooler (port 5432) | Not the direct host (IPv6 only), not the transaction pooler (breaks LISTEN/NOTIFY and pg-boss). |

## Cloudflare Pages settings

- Root directory: `apps/web`
- Build command:
  `cd ../.. && npx -y pnpm@9.15.9 install --frozen-lockfile --filter "@jobradar/web..." && npx -y pnpm@9.15.9 --filter @jobradar/web build`
- Output directory: `dist`
- Variables:
  - `NODE_VERSION=22`
  - `SKIP_DEPENDENCY_INSTALL=1`, because the build command installs with pnpm from the repo root.
  - `API_ORIGIN=https://p01--api--bxx9zx49rfzr.code.run`
  - `PROXY_SECRET` (encrypted): the same value as on the API.

## API settings that depend on the website

- `PUBLIC_URL=https://jobradar-india.pages.dev`: Better Auth trusts only this origin. Set it on the worker
  too, because digest links use it.
- `CLIENT_IP_HEADER=x-client-ip` plus `PROXY_SECRET`. The proxy sends the visitor's address with the
  secret, so rate limits count per visitor. A request without the secret falls back to the
  connecting address.

Memory and connection limits for the 256 MB plan are in `docs/runbooks/memory.md`.
