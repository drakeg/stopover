-- Tests for web push. Run after the migration inside a transaction; always rolls back (ends with 'ALL PASSED').
-- A = ordinary account, G = another account.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  g uuid := '00000000-0000-4000-8000-00000000000b';
  n int; q0 bigint; q1 bigint; ok boolean; r record;
begin
  select count(*) into q0 from private.outbox where kind = 'push';
  execute 'set local role app_user';
  perform set_config('app.user_id', (a)::text, true);
  perform public.save_push_subscription('https://push.example.com/a1', 'pk', 'au', 'test');
  select count(*) into n from public.push_subscriptions;
  assert n = 1, 'owner sees own subscription';
  ok := false; begin perform 1 from private.server_keys; exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot read the signing keys';
  ok := false; begin perform 1 from private.outbox; exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot read the outbox';
  ok := false; begin perform private.push(a, 't', 'b', 'x'); exception when others then ok := true; end;
  assert ok, 'users cannot call private.push';
  ok := false; begin insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://x', 'a', 'b'); exception when others then ok := true; end;
  assert ok, 'no direct inserts';
  perform set_config('app.user_id', (g)::text, true);
  select count(*) into n from public.push_subscriptions;
  assert n = 0, 'others cannot see subscriptions';
  delete from public.push_subscriptions where endpoint = 'https://push.example.com/a1';
  get diagnostics n = row_count;
  assert n = 0, 'others cannot delete subscriptions';
  execute 'reset role';
  insert into public.messages (sender_id, recipient_id, body) values (g, a, 'hello secret text');
  select count(*) into q1 from private.outbox where kind = 'push';
  assert q1 = q0 + 1, 'message queues a push';
  select * into r from private.outbox where kind = 'push' order by id desc limit 1;
  assert r.user_id = a and r.payload->>'title' like 'New message from %' and r.payload::text not like '%secret text%', 'push has sender name but not the text';
  perform private.push(g, 't', 'b', 'x');
  select count(*) into n from private.outbox where kind = 'push';
  assert n = q1, 'no subscription, no request';
  perform private.notify(a, 'business_verified', 'X is verified', 'ok', null);
  select count(*) into n from private.outbox where kind = 'push';
  assert n = q1 + 1, 'notification queues a push';
  execute 'set local role app_user';
  perform public.save_push_subscription('https://push.example.com/a1', 'pk2', 'au2', 'test');
  execute 'reset role';
  select count(*) into n from public.push_subscriptions where endpoint = 'https://push.example.com/a1' and user_id = g;
  assert n = 1, 'device re-registers to the signed-in account';
  raise exception 'ALL PASSED';
end $$;
