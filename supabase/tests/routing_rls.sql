-- Tests for RV profiles, propane restrictions and routing monitoring. Run after the
-- migration inside a transaction; always rolls back (ends with 'ALL PASSED').
-- A = ordinary account, G = an admin account, O = any other non-admin account.
do $$
declare
  a uuid := 'dd16b9ef-cfda-4f26-9302-f59b2532c225';
  g uuid := 'd0913fc4-de12-4b99-ba3c-b833c7c1f378';
  adm uuid := g;
  o uuid := (select u.id from auth.users u where u.id not in (a, g) and not exists (select 1 from public.admins x where x.user_id = u.id) limit 1);
  n int; ok boolean; pid uuid;
begin
  assert exists (select 1 from public.admins where user_id = adm), 'G must be an admin';
  if o is null then -- create a throwaway non-admin user; rolled back with everything else
    o := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
      values (o, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-test-' || o || '@example.com', now(), now());
  end if;
  -- service role (Edge Function) logs a call
  insert into public.routing_calls (user_id, fn, provider, ok, latency_ms, credits) values (a, 'route', 'stadia', true, 420, 1);

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- RV profiles: owner only
  insert into public.rv_profiles (name, height_m, width_m, length_m, weight_t, is_default)
    values ('Fifth wheel', 4.11, 2.59, 16.76, 14.5, true) returning id into pid;
  select count(*) into n from public.rv_profiles;
  assert n = 1, 'owner sees own RV';
  ok := false; begin insert into public.rv_profiles (name, height_m, width_m, length_m, weight_t, is_default)
    values ('Second', 4, 2.5, 10, 5, true); exception when unique_violation then ok := true; end;
  assert ok, 'only one default RV per user';
  ok := false; begin insert into public.rv_profiles (user_id, name, height_m, width_m, length_m, weight_t)
    values (o, 'Spoof', 4, 2.5, 10, 5); exception when others then ok := true; end;
  assert ok, 'cannot create an RV for someone else';
  ok := false; begin insert into public.rv_profiles (name, height_m, width_m, length_m, weight_t)
    values ('Giant', 9, 2.5, 10, 5); exception when check_violation then ok := true; end;
  assert ok, 'height is range-checked';

  -- propane restrictions: readable, not writable by users
  select count(*) into n from public.propane_restrictions;
  assert n >= 4, 'users can read propane restrictions';
  ok := false; begin insert into public.propane_restrictions (name, kind, lat, lng, rule) values ('x', 'road', 1, 1, 'x'); exception when others then ok := true; end;
  assert ok, 'users cannot add restrictions';
  update public.propane_restrictions set rule = 'hacked';
  get diagnostics n = row_count;
  assert n = 0, 'users cannot edit restrictions';

  -- monitoring: no direct reads, stats are admin-only
  select count(*) into n from public.routing_calls;
  assert n = 0, 'users cannot read routing calls';
  ok := false; begin insert into public.routing_calls (fn, provider, ok, latency_ms) values ('route', 'x', true, 1); exception when others then ok := true; end;
  assert ok, 'users cannot write routing calls';
  ok := false; begin perform public.routing_stats(24); exception when insufficient_privilege then ok := true; end;
  assert ok, 'routing_stats is admin-only';

  -- another user sees none of A's RVs and cannot change them
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  select count(*) into n from public.rv_profiles;
  assert n = 0, 'others cannot see RVs';
  update public.rv_profiles set name = 'mine' where id = pid;
  get diagnostics n = row_count;
  assert n = 0, 'others cannot edit RVs';
  delete from public.rv_profiles where id = pid;
  get diagnostics n = row_count;
  assert n = 0, 'others cannot delete RVs';

  -- admin: stats and restriction edits
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  select count(*) into n from public.routing_stats(24) s where s.fn = 'route' and s.provider = 'stadia' and s.calls >= 1;
  assert n = 1, 'admin sees routing stats';
  update public.propane_restrictions set verified_at = now() where name like 'Fort McHenry%';
  get diagnostics n = row_count;
  assert n = 1, 'admin can verify a restriction';
  select count(*) into n from public.rv_profiles;
  assert n = 0, 'admins do not see users'' RVs';

  execute 'reset role';
  raise notice 'ALL PASSED';
end $$;
