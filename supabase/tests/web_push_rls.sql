-- Tests for web push. Run after the migration inside a transaction; always rolls back (ends with 'ALL PASSED').
-- Requires the Vault secret push_hook_secret. A = ordinary account, G = another account.
do $$
declare
  a uuid := 'dd16b9ef-cfda-4f26-9302-f59b2532c225';
  g uuid := 'd0913fc4-de12-4b99-ba3c-b833c7c1f378';
  n int; q0 bigint; q1 bigint; ok boolean; r record;
begin
  select count(*) into q0 from net.http_request_queue;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.save_push_subscription('https://push.example.com/a1', 'pk', 'au', 'test');
  select count(*) into n from public.push_subscriptions;
  assert n = 1, 'owner sees own subscription';
  ok := false; begin perform public.push_config(); exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot read push config';
  ok := false; begin perform private.push(a, 't', 'b', 'x'); exception when others then ok := true; end;
  assert ok, 'users cannot call private.push';
  ok := false; begin insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://x', 'a', 'b'); exception when others then ok := true; end;
  assert ok, 'no direct inserts';
  perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true);
  select count(*) into n from public.push_subscriptions;
  assert n = 0, 'others cannot see subscriptions';
  delete from public.push_subscriptions where endpoint = 'https://push.example.com/a1';
  get diagnostics n = row_count;
  assert n = 0, 'others cannot delete subscriptions';
  execute 'reset role';
  insert into public.messages (sender_id, recipient_id, body) values (g, a, 'hello secret text');
  select count(*) into q1 from net.http_request_queue;
  assert q1 = q0 + 1, 'message queues a push';
  select * into r from net.http_request_queue order by id desc limit 1;
  assert r.url like '%/functions/v1/push' and convert_from(r.body, 'utf8')::jsonb->>'title' like 'New message from %'
     and convert_from(r.body, 'utf8') not like '%secret text%', 'push has sender name but not the text';
  perform private.push(g, 't', 'b', 'x');
  select count(*) into n from net.http_request_queue;
  assert n = q1, 'no subscription, no request';
  perform private.notify(a, 'business_verified', 'X is verified', 'ok', null);
  select count(*) into n from net.http_request_queue;
  assert n = q1 + 1, 'notification queues a push';
  execute 'set local role authenticated';
  perform public.save_push_subscription('https://push.example.com/a1', 'pk2', 'au2', 'test');
  execute 'reset role';
  select count(*) into n from public.push_subscriptions where endpoint = 'https://push.example.com/a1' and user_id = g;
  assert n = 1, 'device re-registers to the signed-in account';
  raise exception 'ALL PASSED';
end $$;
