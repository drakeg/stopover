-- Tests for propane upkeep, routing health alerts and scheduled jobs. Run after the migration;
-- always rolls back (ends with the error 'ALL PASSED').
-- A = ordinary account, ADM = any row in public.admins. Clears routing_calls inside the transaction.
do $$
declare
  a uuid := 'dd16b9ef-cfda-4f26-9302-f59b2532c225';
  adm uuid := (select user_id from public.admins where user_id <> 'dd16b9ef-cfda-4f26-9302-f59b2532c225' limit 1);
  admins int := (select count(*) from public.admins);
  n int; ok boolean; pid uuid; fnname text; msgs text[];
begin
  assert adm is not null, 'needs an admin account';
  delete from public.routing_calls; delete from private.routing_alert_state;
  delete from public.notifications where kind = 'routing_alert';

  -- jobs are scheduled exactly once
  select count(*) into n from cron.job where jobname in ('routing-health', 'prune-routing-calls', 'prune-cron-log') and active;
  assert n = 3, 'three jobs scheduled';

  -- pruning keeps 90 days
  insert into public.routing_calls (fn, provider, ok, latency_ms, created_at) values
    ('route', 'osrm', true, 1, now() - interval '91 days'), ('route', 'osrm', true, 1, now() - interval '89 days');
  perform private.prune_routing_calls();
  select count(*) into n from public.routing_calls;
  assert n = 1, 'prune drops only rows older than 90 days';
  delete from public.routing_calls;

  -- no paid key: everything is a fallback, and that is not an alert
  insert into public.routing_calls (fn, provider, ok, latency_ms, fallback) select 'route', 'osrm', true, 300, true from generate_series(1, 30);
  insert into public.routing_calls (fn, provider, ok, latency_ms, fallback) select 'geocode', 'none', true, 1, true from generate_series(1, 30);
  assert private.check_routing_health() = 0, 'quiet while the paid provider is off';
  -- too few calls
  delete from public.routing_calls;
  insert into public.routing_calls (fn, provider, ok, latency_ms) select 'route', 'stadia', false, 9000 from generate_series(1, 9);
  assert private.check_routing_health() = 0, 'quiet under 10 calls';
  -- one more trips errors and slowness; with OSRM covering, fallback too
  insert into public.routing_calls (fn, provider, ok, latency_ms) values ('route', 'stadia', true, 9000);
  insert into public.routing_calls (fn, provider, ok, latency_ms, fallback) select 'route', 'osrm', true, 300, true from generate_series(1, 9);
  select array_agg(message) into msgs from private.routing_health(24);
  assert msgs = array['route: 90% fell back to free services', 'route via stadia: 90% errors', 'route via stadia: slow (p95 9000 ms)'], 'messages: ' || msgs::text;
  assert private.check_routing_health() = 3, 'alerts when thresholds trip';
  select count(*) into n from public.notifications where kind = 'routing_alert';
  assert n = admins, 'one notification per admin';
  assert private.check_routing_health() = 0, 'does not repeat while it lasts';
  update private.routing_alert_state set notified_at = now() - interval '25 hours';
  assert private.check_routing_health() = 3, 'daily reminder';
  -- clears, then flaps back: silent within 6 h, new after that
  update private.routing_alert_state set last_seen = now() - interval '5 hours', notified_at = now() - interval '5 hours';
  assert private.check_routing_health() = 0, 'flapping stays quiet';
  update private.routing_alert_state set last_seen = now() - interval '7 hours', notified_at = now() - interval '7 hours';
  assert private.check_routing_health() = 3, 'alerts again after a real recovery';

  -- ordinary user
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  if not private.is_admin() then
    foreach fnname in array array['public.routing_alerts(24)', 'public.admin_test_alert()'] loop
      ok := false; begin execute 'select ' || fnname; exception when insufficient_privilege then ok := true; end;
      assert ok, fnname || ' is admin-only';
    end loop;
    select count(*) into n from public.notifications where kind = 'routing_alert';
    assert n = 0, 'users do not see routing alerts';
    update public.propane_restrictions set verified_at = now();
    get diagnostics n = row_count;
    assert n = 0, 'users cannot verify restrictions';
  end if;
  foreach fnname in array array['public.admin_email_config()', 'private.check_routing_health()', 'private.routing_health(24)',
                                'private.email_admins(''x'', ''x'')', 'private.prune_routing_calls()'] loop
    ok := false; begin execute 'select ' || fnname; exception when insufficient_privilege then ok := true; end;
    assert ok, fnname || ' is not callable by users';
  end loop;

  -- admin
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  select count(*) into n from public.routing_alerts(24);
  assert n = 3, 'admin reads warnings';
  perform public.admin_test_alert();
  select count(*) into n from public.notifications where title = 'Test alert';
  assert n = 1, 'test alert reaches the admin who asked';

  insert into public.propane_restrictions (name, kind, lat, lng, rule) values ('Test Tunnel', 'tunnel', 40, -75, 'No propane.') returning id into pid;
  ok := false; begin update public.propane_restrictions set verified_at = now() where id = pid; exception when check_violation then ok := true; end;
  assert ok, 'cannot verify without a source';
  ok := false; begin update public.propane_restrictions set source_url = 'javascript:alert(1)' where id = pid; exception when check_violation then ok := true; end;
  assert ok, 'source must be a web address';
  update public.propane_restrictions set source_url = 'https://example.gov/rules', verified_at = now() where id = pid;
  select count(*) into n from public.propane_restrictions where id = pid and verified_at is not null;
  assert n = 1, 'admin verifies with a source';
  update public.propane_restrictions set active = false where id = pid;
  select count(*) into n from public.propane_restrictions where id = pid and verified_at is not null;
  assert n = 1, 'turning a row off keeps its verification';
  update public.propane_restrictions set radius_m = 2000 where id = pid;
  select count(*) into n from public.propane_restrictions where id = pid and verified_at is null;
  assert n = 1, 'editing what was checked clears verification';
  delete from public.propane_restrictions where id = pid;
  get diagnostics n = row_count;
  assert n = 1, 'admin deletes';

  execute 'reset role';
  raise exception 'ALL PASSED';
end $$;
