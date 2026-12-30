-- Sprint 11: web push. Devices register a push subscription; new notifications and messages
-- queue a push. private.push is a placeholder here: 20261230200000_own_server.sql has the real one.

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default app_auth.uid() references app_auth.users(id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
create policy "own push subscriptions read"   on public.push_subscriptions for select to app_user using (user_id = (select app_auth.uid()));
create policy "own push subscriptions remove" on public.push_subscriptions for delete to app_user using (user_id = (select app_auth.uid()));

-- Register this device for the signed-in user (a device that switches accounts moves to the new one).
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values ((select app_auth.uid()), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
$$;

create function private.push(p_user uuid, p_title text, p_body text, p_tag text, p_url text default './') returns void
language plpgsql security definer set search_path = '' as $$ begin return; end $$;

create function private.push_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.push(new.user_id, new.title, coalesce(new.body, ''), new.kind || ':' || coalesce(new.ref_id::text, new.id::text));
  return new;
end;
$$;
create trigger notifications_push after insert on public.notifications
  for each row execute function private.push_notification();

-- Messages: sender's first name only, never the text (lock screens are public).
create function private.push_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.push(new.recipient_id, 'New message from ' || private.first_name(new.sender_id),
                       'Open Stopover to read and reply.', 'msg:' || new.sender_id::text);
  return new;
end;
$$;
create trigger messages_push after insert on public.messages
  for each row execute function private.push_message();

revoke all on function public.save_push_subscription(text, text, text, text) from public, app_anon;
grant execute on function public.save_push_subscription(text, text, text, text) to app_user;
revoke all on function private.push(uuid, text, text, text, text) from public, app_anon, app_user;
