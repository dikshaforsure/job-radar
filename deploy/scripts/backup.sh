#!/usr/bin/env bash
# Nightly logical backup to Cloudflare R2 (run by jobradar-backup.timer).
# Restore steps: docs/runbooks/restore.md
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./backup.env; set +a

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
docker compose exec -T postgres pg_dump -U jobradar -d jobradar -Fc \
  | rclone rcat "r2:${R2_BUCKET}/pg/jobradar-${stamp}.dump"
rclone delete --min-age "${KEEP_DAYS:-30}d" "r2:${R2_BUCKET}/pg/"
echo "backup jobradar-${stamp}.dump uploaded"
