-- Sprint 11: in-app notifications. Rows are written only by triggers (security definer);
-- users read and mark their own. The same rows will later feed email / web-push delivery.

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('review_reply', 'business_verified', 'business_rejected', 'claim_pending', 'report_new')),
  title      text not null check (char_length(title) <= 200),
  body       text check (char_length(body) <= 500),
  ref_id     uuid,                     -- review, business or report the notification is about
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
alter table public.notifications enable row level security;
create policy "own notifications read" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
-- no insert/update/delete policies: writes go through triggers and the RPCs below

create function private.notify(p_user uuid, p_kind text, p_title text, p_body text, p_ref uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, body, ref_id)
  values (p_user, p_kind, left(p_title, 200), left(p_body, 500), p_ref);
$$;

create function private.notify_admins(p_kind text, p_title text, p_body text, p_ref uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, body, ref_id)
  select a.user_id, p_kind, left(p_title, 200), left(p_body, 500), p_ref from public.admins a;
$$;

-- A business replied to your review (first reply only; edits don't re-notify).
create function private.on_review_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
declare rv public.reviews; biz text;
begin
  select * into rv from public.reviews where id = new.review_id;
  select name into biz from public.businesses where id = new.business_id;
  if rv.user_id is not null then
    perform private.notify(rv.user_id, 'review_reply', coalesce(biz, 'The owner') || ' replied to your review', new.reply, new.review_id);
  end if;
  return new;
end;
$$;
create trigger review_replies_notify after insert on public.review_replies
  for each row execute function private.on_review_reply();

-- New claim → admins; verified / rejected → owner.
create function private.on_business_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify_admins('claim_pending', 'New business claim: ' || new.name, new.claimant_role, new.id);
  elsif new.status is distinct from old.status and new.status = 'verified' then
    perform private.notify(new.owner_id, 'business_verified', new.name || ' is verified on Stopover',
      coalesce(new.review_note, 'Travelers now see your listing, offer and RV details.'), new.id);
  elsif new.status is distinct from old.status and new.status = 'rejected' then
    perform private.notify(new.owner_id, 'business_rejected', 'Your claim for ' || new.name || ' wasn’t approved', new.review_note, new.id);
  end if;
  return new;
end;
$$;
create trigger businesses_notify after insert or update of status on public.businesses
  for each row execute function private.on_business_change();

-- New report → admins (no reporter identity in the text).
create function private.on_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify_admins('report_new',
    case when new.review_id is not null then 'A review was reported'
         when new.message_id is not null then 'A message was reported'
         when new.checkin_id is not null then 'A check-in was reported'
         else 'A traveler was reported' end,
    new.reason, new.id);
  return new;
end;
$$;
create trigger reports_notify after insert on public.reports
  for each row execute function private.on_report();

-- Mark some (or all) of your notifications read; also drops your read ones older than 90 days.
create function public.mark_notifications_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now()
  where user_id = (select auth.uid()) and read_at is null and (p_ids is null or id = any(p_ids));
  delete from public.notifications
  where user_id = (select auth.uid()) and read_at < now() - interval '90 days';
$$;

revoke all on function private.notify(uuid, text, text, text, uuid), private.notify_admins(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

alter publication supabase_realtime add table public.notifications;
