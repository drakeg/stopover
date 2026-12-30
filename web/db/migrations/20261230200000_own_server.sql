-- Stopover's own server takes over from Supabase Auth, Edge Functions, Vault, pg_net and pg_cron.
-- Runs on new installs and on the converted live database, so it can't assume either.

-- ---------- What the browser may touch ----------
-- Row-level security decides which rows; this decides which tables. Admins, suspensions, review
-- replies and routing logs are reached only through functions.
revoke all on all tables in schema public from app_anon, app_user;
grant select, insert, update, delete on public.places, public.trips, public.profiles, public.lists, public.list_members,
  public.list_invites, public.reviews, public.checkins, public.messages, public.friend_invites, public.blocks, public.reports,
  public.businesses, public.rv_profiles, public.propane_restrictions, public.push_subscriptions, public.notifications to app_user;

revoke all on function public.touch_updated_at() from public, app_anon, app_user;

-- ---------- Accounts ----------
-- Lets the app offer "create the admin account" until there is one. Returns a boolean, nothing else.
create or replace function public.admin_exists() returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.admins) $$;
revoke all on function public.admin_exists() from public;
grant execute on function public.admin_exists() to app_anon, app_user;

-- Every account gets a profile. The server marks the first-run account with setup_admin (browsers
-- can't set it); the lock makes simultaneous setups take turns, so one wins.
create function private.on_account_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(left(trim(new.raw_user_meta_data->>'display_name'), 80), ''))
  on conflict (id) do nothing;
  if new.raw_user_meta_data->>'setup_admin' = 'true' then
    perform pg_advisory_xact_lock(hashtext('starter_first_admin'));
    insert into public.admins (user_id) select new.id where not exists (select 1 from public.admins);
  end if;
  return new;
end $$;
revoke all on function private.on_account_created() from public;
create trigger account_created after insert on app_auth.users for each row execute function private.on_account_created();

-- ---------- Outgoing push and email ----------
-- Triggers queue here; the server sends right after the request that queued it (server/outbox.js).
create table private.outbox (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind in ('push', 'email')),
  user_id    uuid references app_auth.users (id) on delete cascade, -- email: null means every admin
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
alter table private.outbox enable row level security;

-- Keys the server makes for itself on first use, so there is nothing to set up.
create table private.server_keys (name text primary key, value jsonb not null);
alter table private.server_keys enable row level security;

create or replace function private.push(p_user uuid, p_title text, p_body text, p_tag text, p_url text default './') returns void
language sql security definer set search_path = '' as $$
  insert into private.outbox (kind, user_id, payload)
  select 'push', p_user, jsonb_build_object('title', left(p_title, 120), 'body', left(p_body, 240), 'tag', p_tag, 'url', p_url)
  where exists (select 1 from public.push_subscriptions where user_id = p_user);
$$;

create or replace function private.email_admins(p_subject text, p_body text, p_user uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into private.outbox (kind, user_id, payload)
  values ('email', p_user, jsonb_build_object('subject', left(p_subject, 200), 'text', left(p_body, 4000)));
$$;

-- The alert text used to carry the old address; the server adds the current one.
create or replace function private.check_routing_health() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; due text[] := '{}'; last_sent timestamptz;
begin
  delete from private.routing_alert_state where last_seen < now() - interval '6 hours';
  for r in select * from private.routing_health(24) loop
    select notified_at into last_sent from private.routing_alert_state where key = r.key;
    if last_sent is null or last_sent <= now() - interval '24 hours' then
      due := due || r.message;
      last_sent := now();
    end if;
    insert into private.routing_alert_state (key, notified_at) values (r.key, last_sent)
      on conflict (key) do update set last_seen = now(), notified_at = excluded.notified_at;
  end loop;
  if cardinality(due) > 0 then
    perform private.notify_admins('routing_alert', 'Map & routing needs attention', array_to_string(due, E'\n'), null);
    perform private.email_admins('Stopover: map & routing needs attention',
      'In the last 24 hours:' || E'\n\n- ' || array_to_string(due, E'\n- ')
      || E'\n\nDetails: Stopover > Account > Moderation > Map & routing health');
  end if;
  return cardinality(due);
end $$;

-- ---------- Upkeep ----------
-- Replaces the pg_cron jobs. The server calls this after map and routing requests, the only thing
-- the checks look at; it does its work at most every 15 minutes.
create table private.upkeep (id boolean primary key default true check (id), ran_at timestamptz not null default '-infinity');
alter table private.upkeep enable row level security;
insert into private.upkeep default values;

create function private.run_upkeep() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.upkeep set ran_at = now() where ran_at < now() - interval '15 minutes';
  if not found then return false; end if;
  perform private.check_routing_health();
  perform private.prune_routing_calls();
  delete from private.outbox where created_at < now() - interval '1 day';
  return true;
end $$;

revoke all on function private.push(uuid, text, text, text, text), private.email_admins(text, text, uuid),
  private.check_routing_health(), private.run_upkeep() from public, app_anon, app_user;

-- ---------- Leftovers on a database that came from Supabase ----------
drop function if exists public.push_config();
drop function if exists public.admin_email_config(uuid);
do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname in ('routing-health', 'prune-routing-calls', 'prune-cron-log');
  end if;
end $$;
