-- Sprint 14: propane restriction upkeep, off-app routing health alerts, scheduled jobs.

create extension if not exists pg_cron;

-- ---------- Propane restrictions: what "verified" means ----------
-- The source is shown to travelers as a link, so it must be a web address, and a row
-- can only be verified when it names the page it was checked against.
alter table public.propane_restrictions
  add constraint propane_name_len check (char_length(btrim(name)) between 1 and 120),
  add constraint propane_rule_len check (char_length(btrim(rule)) between 1 and 500),
  add constraint propane_source_web check (source_url ~* '^https?://' and char_length(source_url) <= 500),
  add constraint propane_verified_has_source check (verified_at is null or source_url is not null);

-- Changing what was checked (place, reach, rule or source) needs a fresh check.
create function private.propane_restriction_edited() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.verified_at is not distinct from old.verified_at
     and (new.name, new.kind, new.state, new.lat, new.lng, new.radius_m, new.rule, new.source_url)
         is distinct from (old.name, old.kind, old.state, old.lat, old.lng, old.radius_m, old.rule, old.source_url) then
    new.verified_at := null;
  end if;
  return new;
end $$;
create trigger propane_restriction_edited before update on public.propane_restrictions
  for each row execute function private.propane_restriction_edited();

-- ---------- Routing health: one set of thresholds for the panel and the alerts ----------
-- Needs 10+ calls. Errors > 5% or p95 > 3 s per call and provider; fallbacks > 20% of the calls
-- that tried the paid provider. While no Stadia key is set every call is a "fallback" by
-- design, so without paid attempts there is nothing to warn about.
create function private.routing_health(hours integer)
returns table (key text, message text)
language sql stable security definer set search_path = '' as $$
  with c as (
    select * from public.routing_calls
    where created_at > now() - make_interval(hours => greatest(1, least(hours, 24 * 31)))
  ), by_provider as (
    select fn, provider, count(*) as calls, count(*) filter (where not ok) as errors,
           (percentile_cont(0.95) within group (order by latency_ms))::integer as p95
    from c where provider <> 'none' group by fn, provider having count(*) >= 10
  ), paid as (
    select fn, count(*) filter (where provider = 'stadia') as tried, count(*) filter (where fallback and provider <> 'none') as fell_back
    from c group by fn
  )
  select fn || ':' || provider || ':errors', fn || ' via ' || provider || ': ' || round(100.0 * errors / calls) || '% errors'
    from by_provider where errors > 0.05 * calls
  union all
  select fn || ':' || provider || ':slow', fn || ' via ' || provider || ': slow (p95 ' || p95 || ' ms)'
    from by_provider where p95 > 3000
  union all
  select fn || ':fallback', fn || ': ' || least(100, round(100.0 * fell_back / tried)) || '% fell back to free services'
    from paid where tried >= 10 and fell_back > 0.2 * tried
  order by 1;
$$;

create function public.routing_alerts(hours integer default 24) returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query select h.message from private.routing_health(hours) h;
end $$;

-- ---------- Alert delivery: inbox + web push (existing trigger) and email ----------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('review_reply', 'business_verified', 'business_rejected', 'claim_pending', 'report_new', 'routing_alert'));

-- For the admin-email Edge Function only (service role): the shared hook secret and
-- admins' confirmed addresses (all admins, or just p_user when they are one).
create function public.admin_email_config(p_user uuid default null) returns table (hook_secret text, emails text[])
language sql stable security definer set search_path = '' as $$
  select (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret'),
         (select coalesce(array_agg(u.email::text), '{}') from public.admins a join auth.users u on u.id = a.user_id
          where u.email is not null and u.email_confirmed_at is not null and (p_user is null or a.user_id = p_user));
$$;

-- Fire-and-forget, like private.push. The function does nothing until its email secrets are set.
create function private.email_admins(p_subject text, p_body text, p_user uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_hook_secret';
  if secret is null then return; end if;
  perform net.http_post(
    url     := 'https://bjjfgdxwqzthdjeebbyf.supabase.co/functions/v1/admin-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-stopover-hook', secret),
    body    := jsonb_build_object('subject', left(p_subject, 200), 'text', left(p_body, 4000), 'user_id', p_user),
    timeout_milliseconds := 10000);
end $$;

-- One row per warning now firing. RLS on, no policies: only the job below touches it.
create table private.routing_alert_state (
  key         text primary key,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  notified_at timestamptz not null default now()
);
alter table private.routing_alert_state enable row level security;

-- Tell admins when a warning starts, and once a day while it lasts. A warning must stay clear
-- for 6 hours before it counts as new again, so hovering at a threshold doesn't spam.
-- Returns how many warnings were sent.
create function private.check_routing_health() returns integer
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
      || E'\n\nDetails: Stopover > Account > Moderation > Map & routing health\nhttps://drakeg.github.io/stopover/');
  end if;
  return cardinality(due);
end $$;

-- Lets an admin prove the whole path works on their own devices and inbox.
create function public.admin_test_alert() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  perform private.notify(me, 'routing_alert', 'Test alert', 'Routing health alerts reach you here.', null);
  perform private.email_admins('Stopover: test alert', 'Routing health alerts reach you at this address.', me);
end $$;

revoke all on function private.propane_restriction_edited(), private.routing_health(integer), private.check_routing_health(),
  private.email_admins(text, text, uuid), private.prune_routing_calls() from public, anon, authenticated;
revoke all on function public.admin_email_config(uuid) from public, anon, authenticated;
grant execute on function public.admin_email_config(uuid) to service_role;
revoke all on function public.routing_alerts(integer), public.admin_test_alert() from public, anon;
grant execute on function public.routing_alerts(integer), public.admin_test_alert() to authenticated;

-- ---------- Scheduled jobs (UTC) ----------
select cron.schedule('routing-health', '*/15 * * * *', 'select private.check_routing_health()');
select cron.schedule('prune-routing-calls', '23 8 * * *', 'select private.prune_routing_calls()');
-- pg_cron never trims its own run log.
select cron.schedule('prune-cron-log', '38 8 * * *', $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$);
