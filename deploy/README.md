# Deploying Job Radar (Oracle A1 + Cloudflare)

Architecture and the reasons behind it are in `docs/adr/0003-single-vm-same-origin.md`.

```
Cloudflare (DNS, CDN, WAF) ── Tunnel ──▶ cloudflared ─▶ caddy (SPA + /api) ─▶ api1, api2
                                                                worker ───────┤
                                                    postgres (internal network only)
```

## First-time setup
1. **VM:** Oracle Cloud, Ampere A1 (4 OCPU / 24 GB), Ubuntu 24.04, Mumbai or Hyderabad. Add your SSH public key. Keep the default security list (SSH only); no other inbound ports are needed.
2. **Bootstrap:** `scp deploy/bootstrap.sh ubuntu@<ip>:` then `ssh ubuntu@<ip> sudo bash bootstrap.sh`.
3. **Cloudflare:**
   - Add the domain.
   - Zero Trust → Networks → Tunnels → create a tunnel, then copy its token.
   - Add a public hostname `jobradar.<domain>` → service `http://caddy:80`.
4. **Secrets on the server** (as `deploy`):
   - `/opt/jobradar/.env` from `env.production.example`.
   - `/opt/jobradar/backup.env` from `backup.env.example`.
   - Both `chmod 600`.
5. **Registry access:** `docker login ghcr.io` with a GitHub token that has only `read:packages`.
6. **GitHub repository settings:**
   - Secrets: `DEPLOY_HOST`, `DEPLOY_SSH_KEY` (a new ed25519 key whose public half is in `deploy`'s `authorized_keys`), `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan <host>`).
   - Variables: `DEPLOY_ENABLED=true`, `PUBLIC_URL=https://jobradar.<domain>`.
7. **First deploy:** push to `main`, or run the Deploy workflow by hand. Then seed the company boards once:
   `docker compose run --rm migrate node dist/seed.js`
8. **Uptime check:** add `https://jobradar.<domain>/api/health` to an external monitor (UptimeRobot or Better Stack).

## Everyday operations
| Task | Command (in `/opt/jobradar`) |
|---|---|
| Deploy or roll back a commit | `./scripts/deploy.sh <git sha>` (history in `deploys.log`) |
| Status | `docker compose ps` |
| Logs | `docker compose logs -f --tail 100 api1 worker` |
| Health from the VM | `curl -fsS localhost:8080/api/health` |
| Database shell | `docker compose exec postgres psql -U jobradar` |
| Backup now | `./scripts/backup.sh` |
| Restore | `docs/runbooks/restore.md` |
| Ship logs to Grafana Cloud | fill the `GRAFANA_*` values in `.env`, then `docker compose --profile observability up -d alloy` |

## SSH over Tailscale (recommended)
1. Install Tailscale on the VM and join it to your tailnet.
2. Set `DEPLOY_HOST` to the VM's tailnet name.
3. Add `TS_OAUTH_CLIENT_ID` / `TS_OAUTH_SECRET` secrets (an OAuth client allowed to use `tag:ci`) and set `USE_TAILSCALE=true`.
4. Remove port 22 from the Oracle security list.

## Things to know
- Docker bypasses `ufw`. Nothing here publishes a port except Caddy on `127.0.0.1:8080`; keep it that way.
- Oracle reclaims idle Always Free VMs. A Pay-As-You-Go account (still free within limits) avoids that; set a budget alert.
- `deploy.sh` runs migrations before restarting the API, so every migration must keep the previous release working (expand, then contract in a later release).
- Visitor IPs: Caddy takes the visitor's address from `Cf-Connecting-Ip` (trusted only from cloudflared on the private network) and passes it on as the only `X-Forwarded-For` entry. Without that, every visitor would share the tunnel's IP and the public rate limits would be global. After the first deploy, check it from two networks (say, laptop wifi and phone data): `curl -sI https://<your-domain>/api/public/insights | grep -i ratelimit` should count down separately on each. If one count drops for both, the IP is not getting through.
