-- Report a check-in (its note) from "Other travelers", and let moderators end a reported check-in.

-- Only check-ins the reporter can actually see may be reported; the app never learns more than who_is_at shows.
create function public.report_checkin(p_checkin uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.checkins; me uuid := (select app_auth.uid());
begin
  if me is null then raise exception 'Not signed in'; end if;
  select * into c from public.checkins where id = p_checkin;
  if not found or c.ends_at <= now() or not private.can_see_checkin(c.user_id, c.visibility) then
    raise exception 'That check-in is no longer showing.';
  end if;
  if c.user_id = me then raise exception 'That’s your own check-in.'; end if;
  if exists (select 1 from public.reports where reporter_id = me and checkin_id = p_checkin and status = 'open') then return; end if;
  if (select count(*) from public.reports where reporter_id = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'You’ve sent a lot of reports today. Please try again tomorrow.';
  end if;
  insert into public.reports (reporter_id, reported_id, checkin_id, reason) values (me, c.user_id, p_checkin, left(trim(p_reason), 1000));
end;
$$;

-- action: 'dismiss' | 'hide-review' | 'end-checkin' | 'suspend'
-- (suspend also hides the reported review and ends all of that person's current check-ins)
create or replace function public.admin_resolve_report(p_report uuid, p_action text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare rep public.reports;
begin
  if not private.is_admin() then raise exception 'Not allowed'; end if;
  select * into rep from public.reports where id = p_report for update;
  if not found then raise exception 'Report not found'; end if;
  if p_action not in ('dismiss', 'hide-review', 'end-checkin', 'suspend') then raise exception 'Unknown action'; end if;
  if p_action in ('hide-review', 'suspend') and rep.review_id is not null then
    update public.reviews set hidden = true where id = rep.review_id;
  end if;
  if p_action = 'end-checkin' then
    if rep.checkin_id is null then raise exception 'This report isn’t about a check-in.'; end if;
    update public.checkins set ends_at = greatest(now(), starts_at + interval '1 millisecond') where id = rep.checkin_id and ends_at > now();
  end if;
  if p_action = 'suspend' then
    if exists (select 1 from public.admins where user_id = rep.reported_id) then raise exception 'Admins can’t be suspended here.'; end if;
    insert into public.suspensions (user_id, reason, created_by) values (rep.reported_id, coalesce(p_note, rep.reason), (select app_auth.uid()))
      on conflict (user_id) do nothing;
    -- end their current check-ins so they disappear right away
    update public.checkins set ends_at = greatest(now(), starts_at + interval '1 millisecond') where user_id = rep.reported_id and ends_at > now();
  end if;
  -- resolve this report and any other open ones about the same thing
  update public.reports set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
         resolution = coalesce(left(p_note, 1000), p_action), resolved_by = (select app_auth.uid()), resolved_at = now()
   where status = 'open'
     and (id = p_report
          or (p_action <> 'dismiss' and rep.review_id is not null and review_id = rep.review_id)
          or (p_action <> 'dismiss' and rep.checkin_id is not null and checkin_id = rep.checkin_id)
          or (p_action = 'suspend' and reported_id = rep.reported_id));
end;
$$;

revoke all on function public.report_checkin(uuid, text) from public, app_anon;
grant execute on function public.report_checkin(uuid, text) to app_user;
