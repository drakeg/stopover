-- Per-user profile and preferences
create table public.profiles (
  id                uuid primary key references app_auth.users(id) on delete cascade,
  display_name      text check (char_length(display_name) <= 80),
  default_detour_mi integer not null default 25 check (default_detour_mi between 1 and 200),
  maps_app          text not null default 'google' check (maps_app in ('google', 'apple')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

alter table public.profiles enable row level security;

create policy "own profile select" on public.profiles for select to app_user using ((select app_auth.uid()) = id);
create policy "own profile insert" on public.profiles for insert to app_user with check ((select app_auth.uid()) = id);
create policy "own profile update" on public.profiles for update to app_user using ((select app_auth.uid()) = id) with check ((select app_auth.uid()) = id);

-- Lets a signed-in user permanently delete their own account.
-- Places, trips and profile go with it (on delete cascade).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := app_auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;
  delete from app_auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, app_anon;
grant execute on function public.delete_my_account() to app_user;
