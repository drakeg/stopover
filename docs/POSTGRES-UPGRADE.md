# PostgreSQL 17 to 19 (Docker Compose)

The new Compose database uses PostgreSQL 19 and a separate named volume. Major
versions cannot open each other's data directories. The original `db` volume
is retained; startup refuses to use an empty 19 cluster when it detects legacy
data. This procedure is for the default local Compose database, not a hosted
or externally managed database.

## Upgrade

1. Stop the old stack without deleting volumes: `docker compose stop`.
   Do **not** use `down -v` or remove the old volume.
2. From the repository root, after checking out this version, run:

   ```sh
   sh ops/upgrade-postgres.sh ./backups
   docker compose up -d
   ```

3. Check sign-in, saved places and the app health endpoint. Keep the printed
   backup directory and original volume until satisfied. The backup contains
   private data and role password hashes. Store it securely, outside Git.

The script requires Docker Compose, Python 3 and network access to the
standard images. It copies the stopped 17 volume into a temporary clone,
exports roles and both databases, checks backup checksums, restores into
the separate 19 volume, and compares per-table row counts. It never writes
to or removes the original volume. It refuses a nonempty target. A failed
restore leaves the target and backup for inspection; do not delete either
until you have reviewed the failure. Custom tablespaces and additional
databases require a separate migration.

Fresh installs with no legacy data start directly on 19. For externally
managed PostgreSQL, use that provider's supported backup/restore process;
this script does not connect to hosted databases.

## Rollback

Stop the new stack. Check out the previous revision and start it against
the retained original `db` volume using the same Compose project name.
The old volume represents the pre-upgrade state. If anyone wrote to 19,
back it up and reconcile those writes before rolling back. Never attach
the 19 data directory to PostgreSQL 17.
