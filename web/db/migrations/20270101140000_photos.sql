-- Sprint 16: photos on places. Kept in the database, so there is no storage service to set up.
-- Everyone on the place's list sees them, like its notes. The browser only goes through the
-- functions below; the table itself has no grants.

create table public.place_photos (
  id         uuid primary key default gen_random_uuid(),
  place_id   uuid not null references public.places (id) on delete cascade,
  user_id    uuid references app_auth.users (id) on delete set null,
  image      bytea not null check (octet_length(image) between 100 and 400000),
  created_at timestamptz not null default now()
);
create index place_photos_place_idx on public.place_photos (place_id, created_at);
create index place_photos_user_idx on public.place_photos (user_id);
alter table public.place_photos enable row level security;
-- Already JPEG, so compressing again only costs time.
alter table public.place_photos alter column image set storage external;

create function private.can_see_place(p_place uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.places p where p.id = p_place and private.is_list_member(p.list_id));
$$;

-- p_image is base64. The app shrinks photos and drops their metadata first; this checks that it did,
-- because a phone photo carries the exact spot it was taken.
create function public.add_place_photo(p_place uuid, p_image text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select app_auth.uid());
  img bytea;
  new_id uuid;
begin
  if me is null or not private.can_see_place(p_place) then raise exception 'That place isn’t on any of your lists.'; end if;
  if length(p_image) > 540000 then raise exception 'That photo is too large.'; end if;
  begin
    img := decode(p_image, 'base64');
  exception when others then raise exception 'That file isn’t a photo Stopover can use.';
  end;
  if substring(img from 1 for 3) <> '\xffd8ff'::bytea then raise exception 'That file isn’t a photo Stopover can use.'; end if;
  if position('\x457869660000'::bytea in img) > 0 then raise exception 'That photo still has its location data. Add it from the Stopover app.'; end if;
  if octet_length(img) not between 100 and 400000 then raise exception 'That photo is too large.'; end if;
  -- Uploads at the same moment take turns, so the limits hold.
  perform pg_advisory_xact_lock(hashtext('place_photos'), hashtext(p_place::text));
  perform pg_advisory_xact_lock(hashtext('user_photos'), hashtext(me::text));
  if (select count(*) from public.place_photos where place_id = p_place) >= 6 then
    raise exception 'A place can have 6 photos. Remove one to add another.';
  end if;
  if (select count(*) from public.place_photos where user_id = me) >= 200 then
    raise exception 'You’ve added 200 photos, the most an account can have. Remove some to add more.';
  end if;
  insert into public.place_photos (place_id, user_id, image) values (p_place, me, img) returning id into new_id;
  return new_id;
end $$;

create function public.place_photo_list(p_place uuid) returns table (id uuid, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select ph.id, ph.created_at from public.place_photos ph
  where ph.place_id = p_place and private.can_see_place(p_place) order by ph.created_at, ph.id;
$$;

-- One at a time, so a slow connection shows the first photo sooner.
create function public.place_photo(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select translate(encode(ph.image, 'base64'), E'\n', '') from public.place_photos ph
  where ph.id = p_id and private.can_see_place(ph.place_id);
$$;

-- Anyone on the list, the same as editing or removing the place.
create function public.delete_place_photo(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.place_photos ph where ph.id = p_id and private.can_see_place(ph.place_id);
$$;

revoke all on public.place_photos from public, app_anon, app_user;
revoke all on function private.can_see_place(uuid), public.add_place_photo(uuid, text), public.place_photo_list(uuid),
  public.place_photo(uuid), public.delete_place_photo(uuid) from public, app_anon, app_user;
grant execute on function public.add_place_photo(uuid, text), public.place_photo_list(uuid),
  public.place_photo(uuid), public.delete_place_photo(uuid) to app_user;
