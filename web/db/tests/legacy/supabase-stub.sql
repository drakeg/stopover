-- Minimal stand-in for the Supabase platform so migrations run on plain Postgres (tests only).
-- Includes Supabase's permissive default privileges, so a missing REVOKE fails the tests.
do $$ begin
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, encrypted_password text,
  email_confirmed_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz,
  created_at timestamptz not null default now()
);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- The other Supabase features Stopover used.
create schema extensions; grant usage on schema extensions to anon, authenticated, service_role;
create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
create schema net;
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ select 1::bigint $$;
create schema cron; create table cron.job (jobid bigint generated always as identity, jobname text, active boolean default true);
create table cron.job_run_details (end_time timestamptz);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job (jobname) values (n) returning jobid $$;
create function cron.unschedule(id bigint) returns boolean language sql as $$ delete from cron.job where jobid = id returning true $$;
create publication supabase_realtime;
