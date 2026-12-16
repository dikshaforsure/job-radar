# Restore Postgres from an R2 backup

Backups: `scripts/backup.sh` runs nightly (systemd `jobradar-backup.timer`) and writes `pg_dump -Fc` files to `r2:$R2_BUCKET/pg/`, keeping 30 days.

## Restore drill (do this monthly)
All commands run as `deploy` in `/opt/jobradar`.

```bash
set -a; . ./backup.env; set +a
rclone lsf "r2:${R2_BUCKET}/pg/" | tail -5            # pick a file
rclone copyto "r2:${R2_BUCKET}/pg/<file>.dump" /tmp/restore.dump

# Drill: restore into a scratch database and count rows.
docker compose exec -T postgres createdb -U jobradar restore_check
docker compose exec -T postgres pg_restore -U jobradar -d restore_check --no-owner < /tmp/restore.dump
docker compose exec -T postgres psql -U jobradar -d restore_check -c "select count(*) from jobs; select count(*) from \"user\";"
docker compose exec -T postgres dropdb -U jobradar restore_check
```

## Real restore (data loss)
```bash
docker compose stop api1 api2 worker
docker compose exec -T postgres dropdb -U jobradar jobradar
docker compose exec -T postgres createdb -U jobradar jobradar
docker compose exec -T postgres pg_restore -U jobradar -d jobradar --no-owner < /tmp/restore.dump
docker compose run --rm migrate
docker compose up -d
curl -fsS localhost:8080/api/health
rm /tmp/restore.dump
```
Point-in-time recovery (WAL-G) is a Phase 2 item. Until then, the worst case loses up to one day of writes.
