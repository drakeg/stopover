-- The app's own authentication. Works on any PostgreSQL 15+; no vendor schema or service.
-- app_auth holds accounts, sessions and one-time tokens and is reachable only by the server's
-- database user. Browser requests run as app_anon or app_user, limited by grants and RLS.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_anon') then create role app_anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'app_user') then create role app_user nologin; end if;
exception when duplicate_object or unique_violation then null; -- another app on this server got there first
end $$;
do $$ begin
  if not pg_has_role(current_user, 'app_anon', 'member') or not pg_has_role(current_user, 'app_user', 'member')
     or current_setting('server_version_num')::int >= 160000 then
    execute format('grant app_anon, app_user to %I', current_user);
  end if;
end $$;

create schema if not exists app_auth;
revoke all on schema app_auth from public;

create table if not exists app_auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) <= 254),
  password_hash text,
  raw_user_meta_data jsonb not null default '{}',
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists users_email_key on app_auth.users (lower(email));

-- Only hashes of session cookies and emailed tokens are stored.
create table if not exists app_auth.sessions (
  token_hash text primary key,
  user_id uuid not null references app_auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on app_auth.sessions (user_id);

create table if not exists app_auth.tokens (
  token_hash text primary key,
  user_id uuid not null references app_auth.users (id) on delete cascade,
  kind text not null check (kind in ('confirm', 'reset', 'email')),
  new_email text,
  expires_at timestamptz not null
);
create index if not exists tokens_user_idx on app_auth.tokens (user_id);

-- Rate limits. Keys are hashed, and rows are deleted once their window ends.
create table if not exists app_auth.attempts (
  key text primary key,
  count int not null default 1,
  resets_at timestamptz not null
);

-- The signed-in user, set by the server for one transaction. Null when signed out.
create or replace function app_auth.uid() returns uuid language sql stable set search_path = '' as
  $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

revoke all on all tables in schema app_auth from public;
grant usage on schema app_auth to app_anon, app_user;
grant execute on function app_auth.uid() to app_anon, app_user;
grant usage on schema public to app_anon, app_user;
