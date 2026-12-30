-- Moves an app that used Supabase Auth onto its own authentication, in place.
-- server/migrate.js runs this once, in one transaction, right after 0001_auth.sql.
-- Accounts keep their id, password, and confirmation state. auth.users itself is left as it was.
-- Stopover's copy also covers the `private` schema and column defaults, which the starter's doesn't.
-- Afterwards Supabase's anon and authenticated roles can no longer touch the public schema.

set local check_function_bodies = off;
revoke all on public.app_migrations from anon, authenticated;

insert into app_auth.users (id, email, password_hash, raw_user_meta_data, email_confirmed_at, last_sign_in_at, banned_until, created_at)
select id, lower(email), nullif(encrypted_password, ''), coalesce(raw_user_meta_data, '{}'), email_confirmed_at, last_sign_in_at, banned_until, coalesce(created_at, now())
from auth.users where email is not null
on conflict (id) do nothing;

do $$
declare
  r record;
  g record;
  def text;
  roles text;
  -- Deparse with every name qualified, so the replacements below are exact.
  old_path text := set_config('search_path', '', true);
begin
  -- Anything else from the vendor's auth schema needs a person to rewrite it.
  select string_agg(x, ', ') into def from (
    select 'function ' || p.oid::regprocedure x from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and p.prosrc ~* '\mauth\.(jwt|role|email|identities|sessions)\M'
    union all
    select format('policy %s on %s', policyname, tablename) from pg_policies where schemaname = 'public'
      and coalesce(qual, '') || coalesce(with_check, '') ~* '\mauth\.(jwt|role|email)\M') y;
  if def is not null then raise exception 'convert these by hand first: %', def; end if;

  -- Foreign keys
  for r in select c.conname, c.conrelid::regclass t, pg_get_constraintdef(c.oid) d from pg_constraint c
           where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.connamespace in ('public'::regnamespace, 'private'::regnamespace) loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
    execute format('alter table %s add constraint %I %s', r.t, r.conname, replace(r.d, 'REFERENCES auth.users', 'REFERENCES app_auth.users'));
  end loop;

  -- Column defaults such as `user_id uuid default auth.uid()`
  for r in select d.adrelid::regclass t, a.attname, pg_get_expr(d.adbin, d.adrelid) e from pg_attrdef d
             join pg_class c on c.oid = d.adrelid join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
           where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and pg_get_expr(d.adbin, d.adrelid) ~ '\mauth\.uid\(\)' loop
    execute format('alter table %s alter column %I set default %s', r.t, r.attname, regexp_replace(r.e, '\mauth\.uid\(\)', 'app_auth.uid()', 'g'));
  end loop;

  -- Policies (before functions, which they may call)
  for r in select * from pg_policies where schemaname = 'public' loop
    select string_agg(distinct case x when 'anon' then 'app_anon' when 'authenticated' then 'app_user' when 'public' then 'public' end, ', ')
      into roles from unnest(r.roles) x where x in ('anon', 'authenticated', 'public');
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    if roles is not null then
      execute format('create policy %I on public.%I as %s for %s to %s', r.policyname, r.tablename, r.permissive, r.cmd, roles)
        || coalesce(' using (' || regexp_replace(r.qual, '\mauth\.uid\(\)', 'app_auth.uid()', 'g') || ')', '')
        || coalesce(' with check (' || regexp_replace(r.with_check, '\mauth\.uid\(\)', 'app_auth.uid()', 'g') || ')', '');
    end if;
  end loop;

  -- Functions
  for r in select p.oid from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind in ('f', 'p')
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
             and p.prosrc ~* '\mauth\.(uid|users)\M' loop
    def := regexp_replace(pg_get_functiondef(r.oid), '\mauth\.(uid|users)\M', 'app_auth.\1', 'gi');
    execute def;
  end loop;

  -- Sign-up triggers
  for r in select t.tgname, pg_get_triggerdef(t.oid) d from pg_trigger t join pg_proc p on p.oid = t.tgfoid
           where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) loop
    execute format('drop trigger %I on auth.users', r.tgname);
    execute replace(r.d, ' ON auth.users ', ' ON app_auth.users ');
  end loop;

  -- Grants: copy anon to app_anon and authenticated to app_user, then take the old ones away.
  for g in
    select a.grantee::regrole::text old, a.privilege_type p, case c.relkind when 'S' then 'sequence ' else 'table ' end || c.oid::regclass obj, null::text col
      from pg_class c, aclexplode(c.relacl) a where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p', 'S')
        and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
    union all
    select a.grantee::regrole::text, a.privilege_type, 'table ' || c.oid::regclass, quote_ident(t.attname)
      from pg_class c join pg_attribute t on t.attrelid = c.oid and not t.attisdropped, aclexplode(t.attacl) a where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
    union all
    select a.grantee::regrole::text, a.privilege_type, 'function ' || p.oid::regprocedure, null
      from pg_proc p, aclexplode(p.proacl) a where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind = 'f'
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    if g.old in ('anon', 'authenticated') then
      execute format('grant %s%s on %s to %s', g.p, coalesce('(' || g.col || ')', ''), g.obj, case g.old when 'anon' then 'app_anon' else 'app_user' end);
      execute format('revoke %s%s on %s from %s', g.p, coalesce('(' || g.col || ')', ''), g.obj, g.old);
    end if;
  end loop;
  revoke usage on schema private from anon, authenticated;
  grant usage on schema private to app_user;
  alter default privileges in schema public revoke all on tables from anon, authenticated;
  alter default privileges in schema public revoke all on sequences from anon, authenticated;
  alter default privileges in schema public revoke all on functions from anon, authenticated;
end $$;
