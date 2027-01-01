-- Email for travelers. Always rolls back (ends with 'ALL PASSED').
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  c uuid := '00000000-0000-4000-8000-00000000000c';
  d uuid := '00000000-0000-4000-8000-00000000000d';
  n int; ok boolean; r record;
begin
  delete from private.outbox;
  insert into public.profiles (id) values (a), (d) on conflict (id) do nothing; -- older accounts get theirs when they open the app
  insert into public.messages (sender_id, recipient_id, body) values (c, a, 'secret text');
  select * into r from private.outbox where kind = 'email';
  assert r.user_id = a and r.payload::text not like '%secret%' and r.payload->>'text' like '%Account > Email alerts%', 'a first message sends an email without its text';
  insert into public.messages (sender_id, recipient_id, body) values (c, a, 'again');
  select count(*) into n from private.outbox where kind = 'email';
  assert n = 1, 'one email until it is read';
  update public.messages set read_at = now() where recipient_id = a;
  insert into public.messages (sender_id, recipient_id, body) values (c, a, 'chatting');
  select count(*) into n from private.outbox where kind = 'email';
  assert n = 1, 'none while they are chatting';
  update public.messages set read_at = now() - interval '1 hour' where recipient_id = a;
  insert into public.messages (sender_id, recipient_id, body) values (c, a, 'later');
  select count(*) into n from private.outbox where kind = 'email';
  assert n = 2, 'a later message sends one again';

  delete from private.outbox;
  perform private.notify(a, 'review_reply', 'Camp replied to your review', 'Thanks', null);
  perform private.notify(a, 'routing_alert', 'Routing', 'x', null);
  select count(*) into n from private.outbox where kind = 'email' and payload->>'subject' = 'Camp replied to your review';
  assert n = 1 and (select count(*) from private.outbox where kind = 'email') = 1, 'updates send an email; routing alerts are sent elsewhere';

  delete from private.outbox;
  execute 'set local role app_user';
  perform set_config('app.user_id', a::text, true);
  update public.profiles set email_messages = false, email_updates = false where id = a;
  update public.profiles set email_messages = false where id = d;
  get diagnostics n = row_count;
  assert n = 0, 'only your own settings';
  ok := false; begin perform private.email_user(d, 'x', 'y'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'users cannot send email';
  execute 'reset role';
  insert into public.messages (sender_id, recipient_id, body) values (d, a, 'hi');
  perform private.notify(a, 'review_reply', 'x', 'y', null);
  select count(*) into n from private.outbox where kind = 'email';
  assert n = 0, 'switched off means off';
  raise exception 'ALL PASSED';
end $$;
