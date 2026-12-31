#!/bin/sh
set -eu
# Never silently replace a legacy database with an empty cluster.
if [ -s /legacy-pgdata/PG_VERSION ] && [ ! -f /var/lib/postgresql/.stopover-pg19-restored ]; then
  echo >&2 "Stopover: legacy PostgreSQL data found. Run ops/upgrade-postgres.sh before starting PostgreSQL 19. See docs/POSTGRES-UPGRADE.md."
  exit 1
fi
exec docker-entrypoint.sh "$@"
