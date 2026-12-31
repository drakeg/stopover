#!/bin/sh
# Copy the stopped legacy volume, back it up, then restore into a separate PG19 volume.
# The original volume is never written to or removed.
set -eu
umask 077
if [ "$#" -ne 1 ]; then
  echo >&2 "Usage: sh ops/upgrade-postgres.sh BACKUP_DIRECTORY"
  exit 2
fi
for tool in docker python3; do
  command -v "$tool" >/dev/null || { echo >&2 "Missing $tool"; exit 1; }
done
config=$(docker compose config --format json)
legacy=$(printf '%s' "$config" | python3 -c 'import json,sys; print(json.load(sys.stdin)["volumes"]["db"]["name"])')
target=$(printf '%s' "$config" | python3 -c 'import json,sys; print(json.load(sys.stdin)["volumes"]["db19"]["name"])')
[ "$legacy" != "$target" ] || { echo >&2 "Legacy and target volumes must differ"; exit 1; }
docker volume inspect "$legacy" >/dev/null
[ -z "$(docker ps -q --filter "volume=$legacy")" ] || {
  echo >&2 "Stop all containers using the legacy volume first (docker compose stop)."
  exit 1
}
[ -z "$(docker ps -q --filter "volume=$target")" ] || {
  echo >&2 "Target volume is in use; stop its containers first."
  exit 1
}
if docker volume inspect "$target" >/dev/null 2>&1; then
  docker run --rm -v "$target:/v:ro" alpine:3.22 sh -c 'test -z "$(ls -A /v)"' || {
    echo >&2 "Target volume is not empty. Inspect it manually; nothing was overwritten."
    exit 1
  }
fi
docker run --rm -v "$legacy:/v:ro" alpine:3.22 sh -c 'test "$(cat /v/PG_VERSION)" = 17' || {
  echo >&2 "Expected a PostgreSQL 17 legacy volume."
  exit 1
}
mkdir -p "$1"
backup=$(mktemp -d "$1/stopover-pg17-XXXXXXXX")
suffix="stopover-upgrade-$$-$(date +%s)"
clone="$suffix-copy"
src="$suffix-source"
dst="$suffix-target"
clone_created=
src_created=
dst_created=
cleanup() {
  if [ -n "$src_created" ]; then docker rm -f "$src" >/dev/null 2>&1 || :; fi
  if [ -n "$dst_created" ]; then docker rm -f "$dst" >/dev/null 2>&1 || :; fi
  if [ -n "$clone_created" ]; then docker volume rm "$clone" >/dev/null 2>&1 || :; fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
docker volume create "$clone" >/dev/null
clone_created=yes
docker run --rm -v "$legacy:/src:ro" -v "$clone:/dst" alpine:3.22 sh -c 'cp -a /src/. /dst/'
docker run -d --network none --name "$src" -e POSTGRES_PASSWORD=postgres -v "$clone:/var/lib/postgresql/data" postgres:17-alpine >/dev/null
src_created=yes
ready() {
  i=0
  until docker exec "$1" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do
    i=$((i+1))
    if [ "$i" -ge 60 ]; then docker logs "$1" >&2; return 1; fi
    sleep 2
  done
}
ready "$src"
databases=$(docker exec "$src" psql -X -Atq -U postgres -d postgres -c "SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY datname")
[ "$databases" = "$(printf 'postgres\nstopover')" ] || {
  echo >&2 "Expected only postgres and stopover databases. Export additional databases separately."
  exit 1
}
spaces=$(docker exec "$src" psql -X -Atq -U postgres -d postgres -c "SELECT count(*) FROM pg_tablespace WHERE spcname NOT IN ('pg_default','pg_global')")
[ "$spaces" = 0 ] || { echo >&2 "Custom tablespaces require a manual migration."; exit 1; }
docker exec "$src" pg_dumpall -U postgres --globals-only > "$backup/globals.sql"
for db in postgres stopover; do
  docker exec "$src" pg_dump -U postgres -Fc --create -d "$db" > "$backup/$db.dump"
  docker exec -i "$src" pg_restore --list < "$backup/$db.dump" >/dev/null
done
cat > "$backup/counts.sql" <<'SQL'
SELECT format('SELECT %L || ''|'' || count(*) FROM ONLY %I.%I',
              n.nspname || '.' || c.relname, n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog','information_schema')
  AND n.nspname NOT LIKE 'pg\_%'
ORDER BY n.nspname, c.relname
\gexec
SQL
for db in postgres stopover; do
  docker exec -i "$src" psql -X -v ON_ERROR_STOP=1 -Atq -U postgres -d "$db" < "$backup/counts.sql" > "$backup/$db.before"
done
if command -v sha256sum >/dev/null; then
  (cd "$backup" && sha256sum globals.sql postgres.dump stopover.dump > SHA256SUMS && sha256sum -c SHA256SUMS)
else
  (cd "$backup" && shasum -a 256 globals.sql postgres.dump stopover.dump > SHA256SUMS && shasum -a 256 -c SHA256SUMS)
fi
docker volume create "$target" >/dev/null
docker run -d --network none --name "$dst" -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=postgres -v "$target:/var/lib/postgresql" postgres:19-alpine >/dev/null
dst_created=yes
ready "$dst"
# The target already has the bootstrap postgres role. Preserve all other roles and grants.
sed '/^CREATE ROLE postgres;$/d' "$backup/globals.sql" | docker exec -i "$dst" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres >/dev/null
docker exec -i "$dst" pg_restore -U postgres --exit-on-error --clean --if-exists --create -d template1 < "$backup/postgres.dump"
docker exec -i "$dst" pg_restore -U postgres --exit-on-error --create -d postgres < "$backup/stopover.dump"
for db in postgres stopover; do
  docker exec -i "$dst" psql -X -v ON_ERROR_STOP=1 -Atq -U postgres -d "$db" < "$backup/counts.sql" > "$backup/$db.after"
  diff -u "$backup/$db.before" "$backup/$db.after"
done
docker exec "$dst" touch /var/lib/postgresql/.stopover-pg19-restored
echo "Restore verified. Backup retained at $backup. Start with: docker compose up -d"
echo "Legacy volume $legacy remains intact; do not remove it until you verify the app."
