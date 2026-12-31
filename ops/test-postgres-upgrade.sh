#!/bin/sh
# CI only: use a unique Compose project and disposable synthetic data.
set -eu
case "$COMPOSE_PROJECT_NAME" in stopover-upgrade-ci) ;; *) echo >&2 "Refusing non-CI project"; exit 1;; esac
config=$(docker compose config --format json)
legacy=$(printf '%s' "$config" | python3 -c 'import json,sys; print(json.load(sys.stdin)["volumes"]["db"]["name"])')
target=$(printf '%s' "$config" | python3 -c 'import json,sys; print(json.load(sys.stdin)["volumes"]["db19"]["name"])')
seed=stopover-upgrade-ci-seed
if docker volume inspect "$legacy" >/dev/null 2>&1 || docker volume inspect "$target" >/dev/null 2>&1; then
  echo >&2 "CI volumes already exist; refusing to overwrite."
  exit 1
fi
cleanup() {
  docker rm -f "$seed" >/dev/null 2>&1 || :
  docker compose --profile preview down -v >/dev/null 2>&1 || :
}
trap cleanup EXIT
docker volume create "$legacy" >/dev/null
docker run -d --network none --name "$seed" -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=stopover -v "$legacy:/var/lib/postgresql/data" postgres:17-alpine >/dev/null
i=0
until docker exec "$seed" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do
  i=$((i+1)); [ "$i" -lt 60 ] || { docker logs "$seed"; exit 1; }; sleep 2
done
docker exec -i "$seed" psql -X -v ON_ERROR_STOP=1 -U postgres -d stopover <<'SQL'
CREATE ROLE stopover_test_user NOLOGIN;
CREATE TABLE public.upgrade_fixture (id integer PRIMARY KEY, value text NOT NULL);
INSERT INTO public.upgrade_fixture VALUES (1, 'retained'), (2, 'second');
ALTER TABLE public.upgrade_fixture ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_read ON public.upgrade_fixture FOR SELECT TO stopover_test_user USING (id = 1);
GRANT SELECT ON public.upgrade_fixture TO stopover_test_user;
SQL
docker stop "$seed" >/dev/null
docker rm "$seed" >/dev/null
# Starting the new image without restoring must fail closed.
if docker compose up -d --wait db; then
  echo >&2 "Legacy-data guard unexpectedly allowed startup."
  exit 1
fi
docker compose stop db
backup_root=$(mktemp -d)
sh ops/upgrade-postgres.sh "$backup_root"
docker compose up -d --wait db
check() {
  version=$(docker compose exec -T db psql -X -Atq -U postgres -d stopover -c "SHOW server_version_num")
  [ "$version" -ge 190000 ] && [ "$version" -lt 200000 ]
  result=$(docker compose exec -T db psql -X -Atq -U postgres -d stopover -c "SET ROLE stopover_test_user; SELECT id || ':' || value FROM public.upgrade_fixture ORDER BY id")
  [ "$result" = "1:retained" ]
  count=$(docker compose exec -T db psql -X -Atq -U postgres -d stopover -c "SELECT count(*) FROM public.upgrade_fixture")
  [ "$count" = 2 ]
}
check
docker compose restart db
docker compose up -d --wait db
check
# A second invocation must refuse to overwrite the restored target.
docker compose stop db
if sh ops/upgrade-postgres.sh "$backup_root"; then
  echo >&2 "Nonempty target unexpectedly accepted."
  exit 1
fi
echo "PostgreSQL 19 restore, RLS and restart verified."
