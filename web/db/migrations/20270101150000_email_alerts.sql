-- Sprint 16: email for travelers, each kind with its own switch. Nothing is sent until the server
-- has SMTP_URL (server/outbox.js drops the rows), and only ever to a confirmed address.

alter table public.profiles
  add column email_messages boolean not null default true,
  add column email_updates  boolean not null default true;

create function private.email_user(p_user uuid, p_subject text, p_body text) returns void
language sql security definer set search_path = '' as $$
  insert into private.outbox (kind, user_id, payload)
  select 'email', p_user, jsonb_build_object('subject', left(p_subject, 200),
    'text', left(p_body, 4000) || E'\n\nTo stop these emails, go to Account > Email alerts.\n\nOpen Stopover:')
  where p_user is not null;
$$;

-- Review replies, listing decisions, and for admins new claims and reports. Routing alerts have
-- their own email already (private.email_admins).
create function private.email_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'routing_alert' and coalesce((select p.email_updates from public.profiles p where p.id = new.user_id), true) then
    perform private.email_user(new.user_id, new.title, new.title || coalesce(E'\n\n' || new.body, ''));
  end if;
  return new;
end $$;
create trigger notifications_email after insert on public.notifications
  for each row execute function private.email_notification();

-- One email per conversation until it's read, and none while the two are chatting. Neither the
-- text nor the name is included: both are typed by someone the reader may not know.
create function private.email_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select p.email_messages from public.profiles p where p.id = new.recipient_id), true)
    and not exists (select 1 from public.messages m where m.id <> new.id
      and m.sender_id = new.sender_id and m.recipient_id = new.recipient_id
      and (m.read_at is null or m.read_at > now() - interval '10 minutes'))
    and not exists (select 1 from public.messages m where m.sender_id = new.recipient_id and m.recipient_id = new.sender_id
      and m.created_at > now() - interval '10 minutes')
  then
    perform private.email_user(new.recipient_id, 'You have a new message on Stopover', 'Another traveler sent you a message. Open Stopover to read it and reply.');
  end if;
  return new;
end $$;
create trigger messages_email after insert on public.messages
  for each row execute function private.email_message();

revoke all on function private.email_user(uuid, text, text), private.email_notification(), private.email_message()
  from public, app_anon, app_user;
