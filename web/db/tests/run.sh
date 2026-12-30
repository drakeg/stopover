#!/usr/bin/env bash
# Usage: PGHOST=... PGUSER=postgres npm run test:db
# Needs a disposable local Postgres 15+. Drops and recreates the database stopover_test.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PGUSER="${PGUSER:-postgres}" PGOPTIONS="-c client_min_messages=warning"
P="psql -v ON_ERROR_STOP=1 -qX -d stopover_test"
A=00000000-0000-4000-8000-00000000000a B=00000000-0000-4000-8000-00000000000b C=00000000-0000-4000-8000-00000000000c D=00000000-0000-4000-8000-00000000000d
fresh() { psql -v ON_ERROR_STOP=1 -qX -d postgres -c 'drop database if exists stopover_test' -c 'create database stopover_test'; }
migrate() { node -e "
  const { migrate } = await import(process.cwd() + '/server/migrate.js'); const { default: pg } = await import('pg')
  const pool = new pg.Pool({ database: 'stopover_test', host: process.env.PGHOST || '/var/run/postgresql' })
  try { await migrate(pool, { log() {} }) } finally { await pool.end() }" --input-type=module; }
# Each file ends by raising ALL PASSED, which rolls everything back.
rules() {
  for f in db/tests/rls/*.sql; do
    out=$($P -f "$f" 2>&1 || true)
    grep -q 'ALL PASSED' <<<"$out" || { echo "$f FAILED: $out"; exit 1; }
  done
}
# What the finished schema looks like, for comparing the two kinds of install.
shape() { $P -tA <<'SQL'
select 'column', table_schema, table_name, column_name, data_type, column_default, is_nullable from information_schema.columns where table_schema in ('public', 'private', 'app_auth')
union all select 'function', n.nspname, p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef::text, p.proconfig::text,
  (select string_agg(g::regrole || ':' || privilege_type, ',' order by g::regrole::text) from aclexplode(p.proacl) x(o, g, privilege_type, i) where g::regrole::text like 'app\_%')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private', 'app_auth')
union all select 'policy', schemaname, tablename, policyname, cmd, roles::text, coalesce(qual, '') || coalesce(with_check, '') from pg_policies
union all select 'trigger', '', tgrelid::regclass::text, tgname, tgfoid::regproc::text, '', '' from pg_trigger where not tgisinternal
union all select 'constraint', '', conrelid::regclass::text, conname, pg_get_constraintdef(oid), '', '' from pg_constraint where connamespace in ('public'::regnamespace, 'private'::regnamespace) and contype <> 'n'
union all select 'grant', table_schema, table_name, grantee, privilege_type, '', '' from information_schema.role_table_grants where grantee in ('app_anon', 'app_user')
order by 1, 2, 3, 4, 5
SQL
}

# 1. New install.
fresh; migrate
$P -c "insert into app_auth.users (id, email, email_confirmed_at) values ('$A', 'a@example.com', now()), ('$B', 'b@example.com', now()), ('$C', 'c@example.com', now()), ('$D', 'd@example.com', now())" -c "insert into public.admins values ('$B'), ('$C')"
rules
shape > /tmp/stopover-new.txt
echo "ok: new install"

# 2. Starting again changes nothing.
migrate; shape | diff /tmp/stopover-new.txt - && echo "ok: safe to start twice"

# 3. The live site's kind of database (Supabase Auth) converts in place.
fresh
$P -f db/tests/legacy/supabase-stub.sql
$P -c "insert into auth.users (id, email, encrypted_password, email_confirmed_at) values ('$A', 'A@Example.com', '\$2a\$10\$abc', now()), ('$B', 'b@example.com', '\$2a\$10\$def', now()), ('$C', 'c@example.com', '\$2a\$10\$ghi', now()), ('$D', 'd@example.com', null, null)"
for f in db/tests/legacy/2*.sql; do sed -E '/create extension if not exists (pg_net|pg_cron)/d' "$f" | $P -o /dev/null; done
$P -c "insert into public.admins values ('$B'), ('$C')" -c "insert into public.places (user_id, list_id, name, lat, lng) select owner_id, id, 'Kept', 1, 1 from public.lists"
for env in "VERCEL_ENV=preview CONVERT_SUPABASE_AUTH=yes" "CONVERT_SUPABASE_AUTH="; do
  if (export $env; migrate) 2>/dev/null; then echo "converted without permission FAILED ($env)"; exit 1; fi
done
[ "$($P -tA -c "select to_regclass('app_auth.users') is null and to_regclass('public.app_migrations') is null")" = t ] || { echo "a refused conversion left something behind FAILED"; exit 1; }
[ "$($P -tA -c "select count(*) from public.places")" = 4 ]
CONVERT_SUPABASE_AUTH=yes migrate
STATE=$($P -tA -c "select (select string_agg(email || password_hash, ',' order by email) from app_auth.users where password_hash is not null) || '|' || (select count(*) from public.places where name = 'Kept')
  || '|' || (select count(*) from cron.job) || '|' || (select count(*) from pg_constraint where confrelid = 'auth.users'::regclass)
  || '|' || (select count(*) from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosrc ~ '\m(auth|vault|net|cron)\.')
  || '|' || (select count(*) from information_schema.role_table_grants where table_schema in ('public', 'private') and grantee in ('anon', 'authenticated'))
  || '|' || (select count(*) from information_schema.role_routine_grants where routine_schema in ('public', 'private') and grantee in ('anon', 'authenticated'))
  || '|' || has_schema_privilege('authenticated', 'private', 'usage')")
[ "$STATE" = 'a@example.com$2a$10$abc,b@example.com$2a$10$def,c@example.com$2a$10$ghi|4|0|0|0|0|0|false' ] || { echo "convert FAILED ($STATE)"; exit 1; }
rules
shape | diff /tmp/stopover-new.txt - || { echo "converted and new databases differ FAILED"; exit 1; }
echo "ok: converted from Supabase Auth, same as a new install"
echo "ALL DB TESTS PASSED"
