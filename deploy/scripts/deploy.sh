#!/usr/bin/env bash
# Deploy (or roll back to) one image tag: ./scripts/deploy.sh <tag>
# Pulls, migrates, then restarts the two API copies one at a time so the site stays up.
set -euo pipefail
cd "$(dirname "$0")/.."

tag="${1:?usage: deploy.sh <image tag, e.g. a git sha>}"
[[ "$tag" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "bad tag: $tag" >&2; exit 1; }
sed -i "s/^TAG=.*/TAG=${tag}/" .env

docker compose pull --quiet
docker compose up -d postgres
docker compose run --rm migrate

wait_healthy() {
  local id status
  id="$(docker compose ps -q "$1")"
  for _ in $(seq 1 45); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo starting)"
    [[ "$status" == healthy ]] && return 0
    sleep 2
  done
  echo "$1 did not become healthy; roll back with: ./scripts/deploy.sh <previous tag>" >&2
  docker compose logs --tail 50 "$1" >&2
  return 1
}

for svc in api1 api2; do
  docker compose up -d --no-deps "$svc"
  wait_healthy "$svc"
done
docker compose up -d --no-deps worker caddy cloudflared
docker compose up -d --remove-orphans

echo "$tag $(date -u +%FT%TZ)" >> deploys.log
docker image prune -f >/dev/null
echo "deployed $tag"
