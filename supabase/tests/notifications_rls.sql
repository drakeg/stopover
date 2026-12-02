-- Tests for in-app notifications. Run after the migration inside a transaction; always rolls back
-- (ends with 'ALL PASSED'). A = ordinary account / business owner, G = admin.
do $$
declare
  a uuid := 'dd16b9ef-cfda-4f26-9302-f59b2532c225';
  g uuid := 'd0913fc4-de12-4b99-ba3c-b833c7c1f378';
  bid uuid; rv uuid; n int; ok boolean; r record;
begin
  insert into public.reviews (user_id, name, lat, lng, osm_id, rating) values (g, 'Notify Camp', 36.3, -84.3, 'node/notify-test', 4) returning id into rv;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.businesses (name, lat, lng, osm_id, phone, claimant_role) values ('Notify Camp', 36.3, -84.3, 'node/notify-test', '555', 'Owner') returning id into bid;
  ok := false; begin insert into public.notifications (user_id, kind, title) values (a, 'report_new', 'fake'); exception when others then ok := true; end;
  assert ok, 'no direct inserts';
  ok := false; begin perform private.notify(a, 'report_new', 'x', null, null); exception when others then ok := true; end;
  assert ok, 'users cannot call private.notify';

  perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true);
  select count(*) into n from public.notifications where kind = 'claim_pending' and ref_id = bid;
  assert n = 1, 'admin notified of claim';
  perform public.admin_review_business(bid, 'verify', 'Welcome!');

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select * into r from public.notifications where kind = 'business_verified' and ref_id = bid;
  assert r.title = 'Notify Camp is verified on Stopover' and r.body = 'Welcome!', 'owner notified of verification';
  select count(*) into n from public.notifications where kind = 'claim_pending';
  assert n = 0, 'owner does not see admin notifications';
  perform public.reply_to_review(rv, 'Thanks for staying!');
  perform public.reply_to_review(rv, 'Thanks for staying! (edited)');
  insert into public.reports (reported_id, reason) values (g, 'test report');

  perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true);
  select count(*) into n from public.notifications where kind = 'review_reply' and ref_id = rv and title = 'Notify Camp replied to your review';
  assert n = 1, 'reviewer notified once (edits do not re-notify)';
  select count(*) into n from public.notifications where kind = 'report_new' and title = 'A traveler was reported';
  assert n = 1, 'admin notified of report';
  update public.notifications set read_at = now();
  get diagnostics n = row_count;
  assert n = 0, 'no direct updates';
  perform public.mark_notifications_read();
  select count(*) into n from public.notifications where read_at is null;
  assert n = 0, 'mark all read';

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select count(*) into n from public.notifications where read_at is null;
  assert n >= 1, 'marking read only affects your own';
  raise exception 'ALL PASSED';
end $$;
