-- Tests for reporting check-ins. Run after the migration; always rolls back (ends with 'ALL PASSED').
-- A = traveler who checked in, B = another traveler (made admin for the last step).
do $$
declare
  a uuid; b uuid; c uuid; hidden uuid; rid uuid; n int; ok boolean;
begin
  select id into a from auth.users order by created_at limit 1;
  select id into b from auth.users where id <> a order by created_at limit 1;
  insert into public.checkins (user_id, kind, name, lat, lng, starts_at, ends_at, note, visibility)
    values (a, 'here', 'Report Test', 36, -84, now() - interval '1 hour', now() + interval '1 hour', 'spam', 'everyone') returning id into c;
  insert into public.checkins (user_id, kind, name, lat, lng, starts_at, ends_at, note, visibility)
    values (a, 'here', 'Hidden Test', 36, -84, now() - interval '1 hour', now() + interval '1 hour', 'x', 'no-one') returning id into hidden;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform public.report_checkin(c, 'spam note');
  perform public.report_checkin(c, 'again');               -- duplicate open report is ignored
  select count(*) into n from public.reports where checkin_id = c;
  if n <> 1 then raise exception 'expected 1 report, got %', n; end if;

  ok := false; begin perform public.report_checkin(hidden, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'reported a check-in the reporter cannot see'; end if;
  select id into rid from public.reports where checkin_id = c;
  ok := false; begin perform public.admin_resolve_report(rid, 'end-checkin'); exception when others then ok := true; end;
  if not ok then raise exception 'non-admin resolved a report'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.report_checkin(c, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'reported own check-in'; end if;

  execute 'reset role';
  insert into public.admins (user_id) values (b) on conflict do nothing;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  if (select kind from public.admin_reports('open') where id = rid) <> 'check-in' then raise exception 'admin_reports kind'; end if;
  perform public.admin_resolve_report(rid, 'end-checkin');
  execute 'reset role';
  if (select ends_at > now() from public.checkins where id = c) then raise exception 'check-in not ended'; end if;
  if (select status from public.reports where id = rid) <> 'actioned' then raise exception 'report not actioned'; end if;
  if (select ends_at <= now() from public.checkins where id = hidden) then raise exception 'ended the wrong check-in'; end if;

  raise exception 'ALL PASSED';
end $$;
